import { formatPythonString, wrapPythonCall } from '@genara-io/plugin-sdk/declaration';
import type { PythonWriter } from '@genara-io/plugin-sdk/writer';
import type { RouteAccess } from './route-access.js';
import type { ServiceCheck } from './service-check.js';

/** The library the FastAPI docs verify tokens with; from 2.14 on tokens with made-up key ids do not make it load the keys over and over. */
export const JWT_REQUIREMENT = 'pyjwt[crypto]>=2.14,<3';

const MODULE = 'app.access_control';

const DECODE = `claims = jwt.decode(
            credentials.credentials,
            issuer.keys.get_signing_key_from_jwt(credentials.credentials),
            algorithms=["RS256", "ES256"],
            audience=AUDIENCE,
            issuer=issuer.name,
            leeway=30,
            options={"require": ["exp", "iss", "aud", "sub"]},
        )`;

// For a service that hands the token of a caller on: a public route lets any token in, and only a valid one may go to the issuer.
const VERIFY = `def _verify(token: str, issuer: Issuer) -> dict[str, Any]:
    return jwt.decode(
        token,
        issuer.keys.get_signing_key_from_jwt(token),
        algorithms=["RS256", "ES256"],
        audience=AUDIENCE,
        issuer=issuer.name,
        leeway=30,
        options={"require": ["exp", "iss", "aud", "sub"]},
    )


def is_valid_token(token: str, issuer: Issuer) -> bool:
    try:
        _build_caller(_verify(token, issuer))
    except (jwt.InvalidTokenError, jwt.PyJWKClientError):
        return False
    return True


`;

/** `app/access_control.py`: the caller off a verified token, and the dependency that says who may call a route. */
export const renderAccessControl = (audience: string, isTokenHandedOn = false): string => `"""Who may call a route: first the token of the caller is checked, then its roles or its service."""

import logging
import os
from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from http.client import HTTPException as ConnectionFailure
from typing import Annotated, Any

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

AUDIENCE = ${formatPythonString(audience)}

bearer = HTTPBearer(bearerFormat="JWT")
logger = logging.getLogger(__name__)


class IssuerKeys(jwt.PyJWKClient):
    """The public keys of the issuer."""

    def fetch_data(self) -> Any:
        try:
            return super().fetch_data()
        except (jwt.PyJWKClientConnectionError, ConnectionFailure, OSError, ValueError) as error:
            # No fault of the caller, so no 401. PyJWT names only some of the failures a connection can have.
            logger.error("The keys of the issuer cannot be loaded: %s", error)
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE, "The issuer of the tokens does not answer"
            ) from error


@dataclass(frozen=True)
class Issuer:
    name: str
    keys: jwt.PyJWKClient


@lru_cache
def load_issuer() -> Issuer:
    """Where the tokens come from; the app loads it when it starts, so it does not start without the two variables."""
    name, jwks_url = os.environ.get("AUTH_ISSUER"), os.environ.get("AUTH_JWKS_URL")
    if not name or not jwks_url:
        raise RuntimeError("AUTH_ISSUER and AUTH_JWKS_URL must be set: the routes of this service ask for a token")
    return Issuer(name, IssuerKeys(jwks_url, timeout=10))


@dataclass(frozen=True)
class Caller:
    """Who calls, read off a valid token."""

    id: str
    """The user, or the calling service when it calls for nobody."""
    service: str | None
    """The name of the service that calls."""
    is_delegated: bool
    """The service calls for the user \`id\`, whose roles these are."""
    roles: frozenset[str]
    claims: dict[str, Any]


def _read_text(value: object) -> str | None:
    return value if isinstance(value, str) and value else None


def _build_caller(claims: dict[str, Any]) -> Caller:
    subject, named = claims["sub"], claims.get("roles")
    roles = frozenset(role for role in named if isinstance(role, str)) if isinstance(named, list) else frozenset()
    if claims.get("act") is None:
        # The token of a user names the app it signed in with as client_id too: only a service is its own subject (RFC 9068, 2.2).
        return Caller(subject, subject if claims.get("client_id") == subject else None, False, roles, claims)
    # A service calls for the subject. Only the outermost actor counts, those inside it are history (RFC 8693, 4.1).
    act = claims["act"] if isinstance(claims["act"], dict) else {}
    service = _read_text(act.get("client_id")) or _read_text(act.get("sub"))
    if service is None:
        raise jwt.InvalidTokenError("the actor has no name")
    return Caller(subject, service, True, roles, claims)


${isTokenHandedOn ? VERIFY : ''}def read_caller(
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(bearer)],
    issuer: Annotated[Issuer, Depends(load_issuer)],
) -> Caller:
    """The caller of a request; 401 without a valid token. Not async: loading the keys waits for the network."""
    try:
        ${isTokenHandedOn ? 'claims = _verify(credentials.credentials, issuer)' : DECODE}
        return _build_caller(claims)
    except (jwt.InvalidTokenError, jwt.PyJWKClientError) as error:
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            "Invalid token",
            headers={"WWW-Authenticate": 'Bearer error="invalid_token"'},
        ) from error


CurrentCaller = Annotated[Caller, Depends(read_caller)]


class AllowCallers:
    """Lets in a token with one of the roles, or the token of one of the services; without any, nobody."""

    def __init__(self, *, roles: Iterable[str] = (), services: Iterable[str] = ()) -> None:
        self.roles = frozenset(roles)
        self.services = frozenset(services)

    def __call__(self, caller: CurrentCaller) -> None:
        if caller.service in self.services:
            return
        # A service that calls for a user has no more rights than its own: the roles are those of the user.
        if not caller.is_delegated and caller.roles & self.roles:
            return
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This caller may not call this route")
`;

// The width genara/ruff formats to.
const LINE_WIDTH = 120;

/** `dependencies=[Depends(AllowCallers(...))]`, broken into lines as ruff breaks what is too long for one. */
function wrapCallers(allow: string, depends: string, lists: (readonly [string, string[]])[]): string {
  const call = `${allow}(${lists.map(([key, names]) => `${key}=[${names.map(formatPythonString).join(', ')}]`).join(', ')})`;
  if (`    dependencies=[${depends}(${call})],`.length <= LINE_WIDTH) return `dependencies=[${depends}(${call})]`;
  if (`        ${depends}(${call})`.length <= LINE_WIDTH) return `dependencies=[\n        ${depends}(${call})\n    ]`;
  // wrapPythonCall starts with the indent it is given; an argument stands behind the one of the outer call.
  const args = lists.map(([key, names]) => wrapPythonCall(' '.repeat(16), `${key}=[`, names.map(formatPythonString), ']').trimStart());
  return `dependencies=[\n        ${depends}(\n${wrapPythonCall(' '.repeat(12), `${allow}(`, args, ')')}\n        )\n    ]`;
}

/** The option of a route decorator that asks for its callers; a public route has none. */
export function writeAccessOption(access: RouteAccess, file: PythonWriter): string | undefined {
  if (access.kind === 'public') return undefined;
  const depends = file.use('fastapi', 'Depends');
  if (access.kind === 'signedIn') return `dependencies=[${depends}(${file.use(MODULE, 'read_caller')})]`;
  const lists = access.kind === 'closed' ? [] : ([['roles', access.roles], ['services', access.services]] as const).filter(([, names]) => names.length > 0);
  return wrapCallers(file.use(MODULE, 'AllowCallers'), depends, lists);
}

/** The section of the README about tokens. */
export const describeTokens = ({ audience }: ServiceCheck): string => `
## Who may call

The connections of the model decide who may call a route, and \`app/access_control.py\` checks it: 401 without a valid token,
403 for a caller the route does not name, 503 while the issuer does not answer. A caller sends
\`Authorization: Bearer <access token>\`. The token needs:

- a signature (RS256 or ES256) by a key of \`AUTH_JWKS_URL\`, and \`iss\` equal to \`AUTH_ISSUER\`: the app does not start without both
- \`aud\` with \`${audience}\`, \`exp\` and \`sub\`
- \`roles\`, a list of names, for a route that asks for a role
- for a route that asks for a service: \`sub\` and \`client_id\`, both the name of the calling service. When it calls for a user,
  \`sub\` is the user and \`act\` holds the service in \`client_id\` or \`sub\` (RFC 8693); the roles of the user then open nothing

A handler reads the caller with a parameter \`caller: CurrentCaller\`. A route you add yourself is open until its decorator
has \`dependencies=[Depends(AllowCallers(...))]\`.
`;
