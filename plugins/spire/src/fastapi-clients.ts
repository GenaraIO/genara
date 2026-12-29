import { HELPERS, type PluginContext } from '@genara-io/plugin-sdk';
import { formatPythonString } from '@genara-io/plugin-sdk/declaration';
import { type App, editFile } from './edit.js';

const FOLDER = 'app/service_clients';

/** `app/service_clients/service_tokens.py` of an app that makes calls for its users; `hasOwnCalls`: it makes others as itself. */
const buildServiceTokens = (clientId: string, hasOwnCalls: boolean): string => `"""The tokens this app shows to other services beside its certificate, each good for one of them only."""

import asyncio
from collections import defaultdict
from collections.abc import AsyncIterator
from typing import Annotated

import httpx2
from authlib.common.errors import AuthlibBaseError
from authlib.integrations.httpx_client import AsyncOAuth2Client
from fastapi import Depends, Request
from fastapi.security.utils import get_authorization_scheme_param

from app.access_control import Issuer, is_user_token, load_issuer
from app.service_clients.service_client import (
    TIMEOUT_SECONDS,
    ServiceCallError,
    build_client_options,
    read_variable,
)
from app.spire import read_peer

CLIENT_ID = ${formatPythonString(clientId)}


class TokenIssuer:
    """The token endpoint. It gets no secret: it knows the client CLIENT_ID by the certificate of this app (RFC 8705)."""

    def __init__(self, client: AsyncOAuth2Client, url: str) -> None:
        self._client = client
        self._url = url

    async def exchange_token(self, subject_token: str, audience: str) -> str:
        """Trades the token of a user for one that is good for the other service (RFC 8693)."""
        try:
            async with asyncio.timeout(TIMEOUT_SECONDS):
                token = await self._client.fetch_token(
                    self._url,
                    grant_type="urn:ietf:params:oauth:grant-type:token-exchange",
                    audience=audience,
                    subject_token=subject_token,
                    subject_token_type="urn:ietf:params:oauth:token-type:access_token",
                )
            if not token.get("access_token"):
                raise ValueError("no access_token in the answer")
            return str(token["access_token"])
        except (AuthlibBaseError, httpx2.HTTPError, TimeoutError, ValueError) as error:
            raise ServiceCallError(audience, "the issuer gave no token for it") from error


async def open_token_issuer() -> AsyncIterator[TokenIssuer]:
    url = read_variable("AUTH_TOKEN_URL")
    # Without a method the client would leave its name out of the request.
    async with AsyncOAuth2Client(CLIENT_ID, token_endpoint_auth_method="none", **build_client_options()) as client:
        yield TokenIssuer(client, url)


def read_user_token(request: Request, issuer: Annotated[Issuer, Depends(load_issuer)]) -> str | None:
    """The token a request of a user came with; None for a service alone and without a valid token."""
    scheme, token = get_authorization_scheme_param(request.headers.get("Authorization"))
    if scheme.lower() != "bearer" or not token or not is_user_token(token, issuer, read_peer(request)):
        return None
    return token


class ServiceTokens:
    """In a request of a user: tokens that name the user and this app. Else none: the certificate says who calls."""

    def __init__(
        self,
        issuer: Annotated[TokenIssuer, Depends(open_token_issuer, scope="lifespan")],
        subject_token: Annotated[str | None, Depends(read_user_token)],
    ) -> None:
        self._issuer = issuer
        self._subject_token = subject_token
        # Kept per request: the tokens of a caller are gone with the request it came with.
        self._exchanged: dict[str, str] = {}
        self._locks: defaultdict[str, asyncio.Lock] = defaultdict(asyncio.Lock)

    async def get_token(self, audience: str) -> str | None:
        if self._subject_token is None:
            return None
        async with self._locks[audience]:
            if audience not in self._exchanged:
                self._exchanged[audience] = await self._issuer.exchange_token(self._subject_token, audience)
            return self._exchanged[audience]
${
  hasOwnCalls
    ? `
    async def get_app_token(self, _audience: str) -> str | None:
        """For a call no route makes, only a function: this app is the one that acts, and its certificate says so."""
        return None
`
    : ''
}

Tokens = Annotated[ServiceTokens, Depends()]
`;

/** The same file of an app that makes no call for a user. */
const CERTIFICATE_ONLY_TOKENS = `"""This app makes no call for a user: its certificate alone says who calls."""

from typing import Annotated

from fastapi import Depends


class ServiceTokens:
    async def get_token(self, _audience: str) -> str | None:
        return None


Tokens = Annotated[ServiceTokens, Depends()]
`;

/** For an app that hands the token of a user on: a public route lets any token in, also one that is bound to another certificate. */
const HANDED_ON_EDITS: [string, string][] = [
  ['def is_valid_token(token: str, issuer: Issuer) -> bool:\n    try:\n        _build_caller(_verify(token, issuer))\n', `def is_user_token(token: str, issuer: Issuer, peer: Peer | None) -> bool:
    """Whether a token names a user and comes from who may show it."""
    try:
        caller = _bind_caller(_build_caller(_verify(token, issuer)), peer)
`],
  ['        return False\n    return True\n', '        return False\n    return caller.service is None or caller.is_delegated\n'],
];

const CLIENT_EDITS: [string, string][] = [
  ['from pydantic_core import to_jsonable_python\n', 'from pydantic_core import to_jsonable_python\n\nfrom app.spire import load_client_context\n'],
  ['    return {"timeout": TIMEOUT_SECONDS}\n', '    return {"timeout": TIMEOUT_SECONDS, "verify": load_client_context()}\n'],
  ['Callable[[], Awaitable[str]] | None', 'Callable[[], Awaitable[str | None]] | None'],
  [
    '        if self._get_token is not None:\n            sent["authorization"] = f"Bearer {await self._get_token()}"\n',
    '        if self._get_token is not None and (token := await self._get_token()) is not None:\n            sent["authorization"] = f"Bearer {token}"\n',
  ],
];

// The line of the library both grants come from: `authlib>=1.10,<2`.
const TOKEN_REQUIREMENT = /^authlib\b.*\n/m;

// The paragraph of genara/fastapi on tokens for other services, up to its last sentence.
const TOKEN_PARAGRAPH = /\nA service that checks its callers gets a token from `AUTH_TOKEN_URL`[^]*?once a route takes such a client\.\n/;

/** What an app has that calls other services: whether a call goes on for a user, and whether another one does not. */
export type Clients = { hasTokens: boolean; isUserNamed: boolean; hasOwnCalls: boolean };

export async function readClients(ctx: PluginContext, app: App): Promise<Clients | undefined> {
  if (!(await ctx.workspace.exists(`${app.dir}/${FOLDER}/service_client.py`))) return undefined;
  const tokens = await ctx.workspace.read(`${app.dir}/${FOLDER}/service_tokens.py`);
  // Without a call for a user genara/fastapi writes no exchange, also in an app that checks its callers.
  return { hasTokens: tokens !== null, isUserNamed: tokens?.includes('def exchange_token(') === true, hasOwnCalls: tokens?.includes('def get_app_token(') === true };
}

/** Lets the calls to other services show the certificate, and the token exchange as well. */
export async function writeClients(ctx: PluginContext, app: App, { hasTokens, isUserNamed, hasOwnCalls }: Clients): Promise<void> {
  await editFile(ctx, `${app.dir}/${FOLDER}/service_client.py`, CLIENT_EDITS);
  if (!hasTokens) return;
  await ctx.workspace.write(`${app.dir}/${FOLDER}/service_tokens.py`, isUserNamed ? buildServiceTokens(HELPERS.kebab(app.name), hasOwnCalls) : CERTIFICATE_ONLY_TOKENS);
  if (isUserNamed) {
    await editFile(ctx, `${app.dir}/app/access_control.py`, HANDED_ON_EDITS);
    return;
  }
  const requirements = `${app.dir}/requirements.txt`;
  await ctx.workspace.write(requirements, (await ctx.workspace.read(requirements))!.replace(TOKEN_REQUIREMENT, ''));
}

/** The README of genara/fastapi, with what the certificate changes about the tokens. */
export const describeTokens = (readme: string, { isUserNamed, hasOwnCalls }: Pick<Clients, 'isUserNamed' | 'hasOwnCalls'>): string =>
  readme.replace(TOKEN_PARAGRAPH, () =>
    isUserNamed
      ? `
A service that checks its callers knows this app by its certificate. In a request of a user the token of the user is
exchanged at \`AUTH_TOKEN_URL\` for one of the other service (RFC 8693), which names the user in \`sub\` and this app in \`act\`.
${hasOwnCalls ? 'What only functions call gets no token: this app calls as itself.\n' : ''}The app needs the variable to start once a route takes such a client.
`
      : '\nA service that checks its callers knows this app by its certificate.\n',
  );
