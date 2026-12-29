import type { ResolvedEndpoint } from '@genara-io/plugin-sdk';
import { formatPythonString, PYTHON } from '@genara-io/plugin-sdk/declaration';
import { createPythonWriter, type PythonWriter } from '@genara-io/plugin-sdk/writer';
import { listHandlerNames, type Parameter, planCall, writeResponse } from './routes';
import { actsAlone, type CallVariable, type ServiceCalls } from './service-calls.js';
import type { Spec } from './spec';

/** Dependencies that live as long as the app, which hold the HTTP client: fastapi 0.166. */
export const CALLING_REQUIREMENT = 'fastapi[standard]>=0.166,<1';

/** The HTTP client of the FastAPI docs, which also comes with `fastapi[standard]`; the app imports it itself. */
export const HTTP_REQUIREMENT = 'httpx2>=2.0,<3';

/** Both grants with an audience, on httpx2 since 1.10. */
export const OAUTH_REQUIREMENT = 'authlib>=1.10,<2';

const FOLDER = 'app/service_clients';
export const CLIENTS_PACKAGE = 'app.service_clients';

/** The client of one called service: its class and its module. */
export type ServiceClient = ServiceCalls & { className: string; module: string; methods: { endpoint: ResolvedEndpoint; name: string }[] };

export const needsTokens = (calls: ServiceCalls[]): boolean => calls.some(({ audience }) => audience !== undefined);

/** The clients of a service, each name once. */
export function planClients(calls: ServiceCalls[]): ServiceClient[] {
  const classes = new Set<string>(['ServiceClient']);
  const modules = new Set<string>(['service_client', 'service_tokens']);
  return calls.map((call) => {
    const names = listHandlerNames(call.all);
    return {
      ...call,
      className: PYTHON.uniqueName(PYTHON.typeName(`${call.service} client`), classes),
      module: PYTHON.uniqueName(PYTHON.variableName(call.service, 'service'), modules),
      methods: call.called.map((endpoint) => ({ endpoint, name: names.get(endpoint)! })),
    };
  });
}

const renderServiceClient = (): string => `"""What the clients of all services share: one HTTP client, one way to send a request and to read the answer."""

import asyncio
import os
from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import quote

import httpx2
from fastapi import Depends, HTTPException, status
from pydantic import TypeAdapter, ValidationError
from pydantic_core import to_jsonable_python

# A service that does not answer must not hold the request that waits for it.
TIMEOUT_SECONDS = 10


class ServiceCallError(HTTPException):
    """A call to another service that failed.

    \`answered_status\` and \`answer\` are what it said, both None when it said nothing. A route that lets the error
    through answers 502 and tells its caller no more than that.
    """

    def __init__(self, service: str, reason: str, answered_status: int | None = None, answer: Any = None) -> None:
        super().__init__(status.HTTP_502_BAD_GATEWAY, "Bad Gateway")
        self.service = service
        self.reason = reason
        self.answered_status = answered_status
        self.answer = answer

    def __str__(self) -> str:
        return f"{self.service}: {self.reason}"


def build_client_options() -> dict[str, Any]:
    """How this app connects to other services and to the issuer of the tokens."""
    return {"timeout": TIMEOUT_SECONDS}


async def open_http_client() -> AsyncIterator[httpx2.AsyncClient]:
    async with httpx2.AsyncClient(**build_client_options()) as client:
        yield client


HttpClient = Annotated[httpx2.AsyncClient, Depends(open_http_client, scope="lifespan")]


def read_variable(key: str) -> str:
    """A variable from the environment, or from SECRETS_DIR/<key> when a delivery plugin mounts secrets as files."""
    value, folder = os.environ.get(key), os.environ.get("SECRETS_DIR")
    if not value and folder and Path(folder, key).is_file():
        value = Path(folder, key).read_text().strip()
    if not value:
        raise RuntimeError(f"{key} is not set: this app needs it to call other services")
    return value


def _to_text(value: object) -> str:
    plain = to_jsonable_python(value)
    return str(plain).lower() if isinstance(plain, bool) else str(plain)


def encode_segment(value: object) -> str:
    """A value in the path of a route. An empty one, \`.\` or \`..\` would lead to another route."""
    text = "" if value is None else _to_text(value)
    if text in ("", ".", ".."):
        raise ValueError(f'"{text}" cannot stand in a path')
    return quote(text, safe="")


_adapters: dict[Any, TypeAdapter[Any]] = {}


def _get_adapter(annotation: Any) -> TypeAdapter[Any]:
    if annotation not in _adapters:
        _adapters[annotation] = TypeAdapter(annotation)
    return _adapters[annotation]


def _dump(value: object) -> Any:
    """The JSON of a data type, without the fields nobody set."""
    return _get_adapter(type(value)).dump_python(value, mode="json", by_alias=True, exclude_unset=True)


def _list_pairs(fields: object | None) -> list[tuple[str, str]]:
    """The fields of a data type as text: a pair per item of a list, none for a missing value."""
    return [
        (key, _to_text(item))
        for key, value in ({} if fields is None else _dump(fields)).items()
        for item in (value if isinstance(value, list) else [value])
        if item is not None
    ]


def _read_answer(response: httpx2.Response) -> Any:
    if not response.content:
        return None
    return response.json() if "json" in response.headers.get("content-type", "") else response.text


class ServiceClient:
    """Calls one service; \`get_token\` is there for a service that asks for a token."""

    def __init__(
        self,
        service: str,
        url_key: str,
        http: httpx2.AsyncClient,
        get_token: Callable[[], Awaitable[str]] | None = None,
    ) -> None:
        self._service = service
        self._url_key = url_key
        self._http = http
        self._get_token = get_token

    async def _call[T](
        self,
        method: str,
        path: str,
        *,
        returns: type[T] | None = None,
        query: object | None = None,
        headers: object | None = None,
        form: object | None = None,
        body: object | None = None,
    ) -> T:
        """Sends one request and returns the answer as the type \`returns\`, without one as it came."""
        address = read_variable(self._url_key).rstrip("/")
        sent = httpx2.Headers(_list_pairs(headers))
        content: dict[str, Any] = {}
        if form is not None:
            fields: dict[str, list[str]] = {}
            for key, text in _list_pairs(form):
                fields.setdefault(key, []).append(text)
            content = {"data": fields}
        elif body is not None:
            content = {"json": _dump(body)}
        if self._get_token is not None:
            sent["authorization"] = f"Bearer {await self._get_token()}"

        call = f"{method} {path}"
        try:
            async with asyncio.timeout(TIMEOUT_SECONDS):
                response = await self._http.request(
                    method, f"{address}{path}", params=tuple(_list_pairs(query)), headers=sent, **content
                )
        except (httpx2.HTTPError, TimeoutError) as error:
            raise ServiceCallError(self._service, f"no answer to {call}") from error
        try:
            answer = _read_answer(response)
        except ValueError as error:
            reason = f"no JSON in the answer to {call}"
            raise ServiceCallError(self._service, reason, response.status_code, response.text) from error
        if not response.is_success:
            raise ServiceCallError(self._service, f"{response.status_code} to {call}", response.status_code, answer)
        try:
            data: T = answer if returns is None else _get_adapter(returns).validate_python(answer)
        except ValidationError as error:
            reason = f"the answer to {call} does not have the shape of its data type"
            raise ServiceCallError(self._service, reason, response.status_code, answer) from error
        return data
`;

/** `isUserNamed`: some calls go on for the user; `hasOwnCalls`: others the app makes as itself. */
const renderServiceTokens = (clientId: string, isUserNamed: boolean, hasOwnCalls: boolean): string => `"""The tokens this app shows to other services, each good for one of them only."""

import asyncio
from collections import defaultdict
from collections.abc import AsyncIterator
from typing import Annotated, Any

import httpx2
from authlib.common.errors import AuthlibBaseError
from authlib.integrations.httpx_client import AsyncOAuth2Client
from authlib.oauth2.rfc6749 import OAuth2Token
from fastapi import Depends${isUserNamed ? ', Request' : ''}
${isUserNamed ? 'from fastapi.security.utils import get_authorization_scheme_param\n\nfrom app.access_control import Issuer, is_valid_token, load_issuer\n' : '\n'}from app.service_clients.service_client import (
    TIMEOUT_SECONDS,
    ServiceCallError,
    build_client_options,
    read_variable,
)

CLIENT_ID = ${formatPythonString(clientId)}


class TokenIssuer:
    """The token endpoint, where this app is the client CLIENT_ID; keeps the tokens that name the app alone."""

    def __init__(self, client: AsyncOAuth2Client, url: str) -> None:
        self._client = client
        self._url = url
        self._own: dict[str, OAuth2Token] = {}
        self._locks: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)

    async def _fetch(self, audience: str, grant_type: str, **parameters: Any) -> OAuth2Token:
        try:
            async with asyncio.timeout(TIMEOUT_SECONDS):
                token = await self._client.fetch_token(
                    self._url, grant_type=grant_type, audience=audience, **parameters
                )
            if not token.get("access_token"):
                raise ValueError("no access_token in the answer")
            return token
        except (AuthlibBaseError, httpx2.HTTPError, TimeoutError, ValueError) as error:
            raise ServiceCallError(audience, "the issuer gave no token for it") from error

    async def get_own_token(self, audience: str) -> str:
        async with self._locks[audience]:
            token = self._own.get(audience)
            # Fetched anew a minute before it ends, and each time when the issuer does not say when it does.
            if token is None or token.is_expired(leeway=60) is not False:
                token = self._own[audience] = await self._fetch(audience, "client_credentials")
            return str(token["access_token"])
${
  isUserNamed
    ? `
    async def exchange_token(self, subject_token: str, audience: str) -> str:
        """Trades the token of a caller for one that is good for the other service (RFC 8693)."""
        token = await self._fetch(
            audience,
            "urn:ietf:params:oauth:grant-type:token-exchange",
            subject_token=subject_token,
            subject_token_type="urn:ietf:params:oauth:token-type:access_token",
        )
        return str(token["access_token"])
`
    : ''
}

async def open_token_issuer() -> AsyncIterator[TokenIssuer]:
    secret, url = read_variable("AUTH_CLIENT_SECRET"), read_variable("AUTH_TOKEN_URL")
    async with AsyncOAuth2Client(CLIENT_ID, secret, **build_client_options()) as client:
        yield TokenIssuer(client, url)

${
  isUserNamed
    ? `
def read_valid_token(request: Request, issuer: Annotated[Issuer, Depends(load_issuer)]) -> str | None:
    """The token a request came with; None without a valid one, which only a public route lets in."""
    scheme, token = get_authorization_scheme_param(request.headers.get("Authorization"))
    if scheme.lower() != "bearer" or not token or not is_valid_token(token, issuer):
        return None
    return token


class ServiceTokens:
    """In a request with a token: tokens that name its caller and this app. Else tokens of this app alone."""

    def __init__(
        self,
        issuer: Annotated[TokenIssuer, Depends(open_token_issuer, scope="lifespan")],
        subject_token: Annotated[str | None, Depends(read_valid_token)],
    ) -> None:
        self._issuer = issuer
        self._subject_token = subject_token
        # Kept per request: the tokens of a caller are gone with the request it came with.
        self._exchanged: dict[str, str] = {}
        self._locks: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)

    async def get_token(self, audience: str) -> str:
        if self._subject_token is None:
            return await self._issuer.get_own_token(audience)
        async with self._locks[audience]:
            if audience not in self._exchanged:
                self._exchanged[audience] = await self._issuer.exchange_token(self._subject_token, audience)
            return self._exchanged[audience]
${
  hasOwnCalls
    ? `
    async def get_app_token(self, audience: str) -> str:
        """For a call no route makes, only a function: this app is the one that acts, whoever is waiting."""
        return await self._issuer.get_own_token(audience)
`
    : ''
}`
    : `
class ServiceTokens:
    """Tokens of this app: none of its calls goes on for a user."""

    def __init__(self, issuer: Annotated[TokenIssuer, Depends(open_token_issuer, scope="lifespan")]) -> None:
        self._issuer = issuer

    async def get_token(self, audience: str) -> str:
        return await self._issuer.get_own_token(audience)
`
}

Tokens = Annotated[ServiceTokens, Depends()]
`;

/** A brace of the route itself, which an f-string takes for a value unless it is doubled. */
const escapeBraces = (text: string): string => text.replaceAll('{', '{{').replaceAll('}', '}}');

function writePath(file: PythonWriter, client: ServiceClient, endpoint: ResolvedEndpoint, values: string[]): string {
  const left = [...values];
  const segments = endpoint.path.map((segment) => ('text' in segment ? escapeBraces(segment.text) : `{${file.use(`${CLIENTS_PACKAGE}.service_client`, 'encode_segment')}(${left.shift()!})}`));
  const path = `/${[...(client.prefix === '' ? [] : [escapeBraces(client.prefix)]), ...segments].join('/')}`;
  return path.includes('{') ? `f${formatPythonString(path)}` : formatPythonString(path);
}

/** Whether the model says of an endpoint that it answers nothing: its lowest success is a 204. */
function answersNothing(spec: Spec, endpoint: ResolvedEndpoint): boolean {
  const statuses = Object.values(spec.endpointResponseDataTypeAssociations)
    .filter((response) => response.endpointId === endpoint.id)
    .map((response) => response.httpStatusCode ?? 200)
    .filter((status) => status >= 200 && status < 300);
  return statuses.length > 0 && Math.min(...statuses) === 204;
}

function writeMethod(file: PythonWriter, spec: Spec, client: ServiceClient, endpoint: ResolvedEndpoint, name: string, plan: ReturnType<typeof planCall>, sender: string): void {
  const writeType = (parameter: Parameter): string => (parameter.className === undefined ? 'str' : file.use('app.schemas', parameter.className));
  const isSilent = answersNothing(spec, endpoint);
  const type = isSilent ? undefined : writeResponse(endpoint.success, file);
  const returns = isSilent ? 'None' : (type ?? file.use('typing', 'Any'));
  const args = [
    formatPythonString(endpoint.method),
    writePath(file, client, endpoint, plan.pathValues),
    // `Any` is no class: such an answer stays as it came.
    ...(type === undefined || endpoint.success?.dataType.name === 'UNKNOWN' && !endpoint.success.isArray ? [] : [`returns=${type}`]),
    ...plan.slots.map(({ slot, name: parameter }) => `${slot}=${parameter}`),
  ];
  file.wrap(`async def ${name}(`, ['self', ...plan.parameters.map((parameter) => `${parameter.name}: ${writeType(parameter)}`)], `) -> ${returns}:`);
  file.indent(() => void file.wrap(`${isSilent ? '' : 'return '}await ${sender}._call(`, args, ')'));
}

function renderClient(spec: Spec, client: ServiceClient, isUserNamed: boolean): string {
  const isMixed = isUserNamed && client.forUser.size > 0 && actsAlone([client]);
  const plans = client.methods.map(({ endpoint, name }) => ({ endpoint, name, plan: planCall(endpoint) }));
  // A parameter named like an import would shadow it; the import gives way.
  const file = createPythonWriter().declare(client.className, ...plans.flatMap(({ plan }) => plan.parameters.map((parameter) => parameter.name)));
  file.line().line(`class ${client.className}(${file.use(`${CLIENTS_PACKAGE}.service_client`, 'ServiceClient')}):`);
  file.indent(() => {
    file.line(`"""Calls ${client.service}, only the routes the model connects this app with."""`).line();
    const http = `http: ${file.use(`${CLIENTS_PACKAGE}.service_client`, 'HttpClient')}`;
    const target = [formatPythonString(client.service), formatPythonString(client.urlKey), 'http'];
    if (client.audience === undefined) file.line(`def __init__(self, ${http}) -> None:`);
    else file.line(`def __init__(self, ${http}, tokens: ${file.use(`${CLIENTS_PACKAGE}.service_tokens`, 'Tokens')}) -> None:`);
    file.indent(() => {
      const tokenFrom = (method: string): string[] => (client.audience === undefined ? [] : [`lambda: tokens.${method}(${formatPythonString(client.audience)})`]);
      file.wrap('super().__init__(', [...target, ...tokenFrom(isUserNamed && client.forUser.size === 0 ? 'get_app_token' : 'get_token')], ')');
      if (!isMixed) return;
      file.line('# For what only functions call: there this app acts as itself, whoever is waiting.');
      file.wrap(`self._itself = ${file.use(`${CLIENTS_PACKAGE}.service_client`, 'ServiceClient')}(`, [...target, ...tokenFrom('get_app_token')], ')');
    });
    for (const { endpoint, name, plan } of plans) {
      file.line();
      writeMethod(file, spec, client, endpoint, name, plan, isMixed && !client.forUser.has(endpoint.id) ? 'self._itself' : 'self');
    }
  });
  return file.toString();
}

/** The clients of a service and what they share, by path below the service. */
export function renderClients(spec: Spec, serviceName: string, tokenName: string, clients: ServiceClient[], isUserNamed: boolean): [string, string][] {
  return [
    [`${FOLDER}/__init__.py`, `"""The services ${serviceName} calls, a client each."""\n`],
    [`${FOLDER}/service_client.py`, renderServiceClient()],
    ...(needsTokens(clients) ? [[`${FOLDER}/service_tokens.py`, renderServiceTokens(tokenName, isUserNamed, actsAlone(clients))] as [string, string]] : []),
    ...clients.map((client): [string, string] => [`${FOLDER}/${client.module}.py`, renderClient(spec, client, isUserNamed)]),
  ];
}

/** The variables of the calls for `.env-example`; Helm and Docker Compose set the addresses from the connections. */
export const describeVariables = (variables: CallVariable[]): { key: string; description: string }[] =>
  variables.map(({ key, description, isSecret }) => ({ key, description: isSecret ? `${description}\nSecret: supplied by the deployment, not set in Genara.` : description }));

/** The section of the README about the calls to other services. */
export function describeClients(clients: ServiceClient[], tokenName: string, isCallerKnown: boolean, isUserNamed: boolean): string {
  const lines = clients.map(({ service, urlKey }) => `- ${service}: its address in \`${urlKey}\``);
  const tokens = `
A service that checks its callers gets a token from \`AUTH_TOKEN_URL\`, where this app is the client \`${tokenName}\` with
\`AUTH_CLIENT_SECRET\`. ${
    isUserNamed
      ? `In a request with a token, that token is exchanged for one of the other service (RFC 8693): \`sub\` stays
the user, and \`act\` has to name this app, or the other service refuses the call. In a request without one the app shows a
token of its own.${actsAlone(clients) ? '\nWhat only functions call gets a token of the app alone, in every request.' : ''}`
      : `It is a token of the app itself: ${isCallerKnown ? 'only functions call other services, no route does' : 'it checks no tokens'}, so it has no user to name.`
  }
The app needs both variables to start once a route takes such a client.
`;
  return `
## Calls to other services

${lines.join('\n')}
${needsTokens(clients) ? tokens : ''}`;
}
