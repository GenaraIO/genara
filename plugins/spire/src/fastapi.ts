import type { PluginContext } from '@genara-io/plugin-sdk';
import { mergePythonRequirements } from '@genara-io/plugin-sdk/declaration';
import { type App, describeCallers, describeIdentity, editFile, writeSwitch } from './edit.js';
import { describeTokens, readClients, writeClients } from './fastapi-clients.js';

/** The first version that takes a TLS context, which is what a renewed certificate is loaded into. */
const SERVER_REQUIREMENT = 'uvicorn[standard]>=0.48,<1';

/** `app/spire.py`; the part about peers only in an app that checks its callers, which has the package to read a certificate. */
const buildSpirePy = (isChecked: boolean): string => `"""The certificate SPIRE gives the pod of this app: the app serves HTTPS with it and shows it to the services it calls."""

${
  isChecked
    ? `import asyncio
import logging
import os
import ssl
import threading
from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from cryptography import x509
from fastapi import Request
from uvicorn.protocols.http.auto import AutoHTTPProtocol
`
    : `import logging
import os
import ssl
import threading
from collections.abc import Iterable
from functools import lru_cache
from pathlib import Path
from typing import Any
`
}
# The names the SPIFFE helper beside the app gives its files.
CERTIFICATE, KEY, BUNDLE = "fullchain.pem", "privkey.pem", "bundle.pem"

logger = logging.getLogger("uvicorn.error")


def is_off() -> bool:
    """On a machine without SPIRE only: the app then serves plain HTTP and has no name to show to other services."""
    return os.environ.get("SPIFFE_MTLS") == "off"


def _locate(file: str) -> Path:
    return Path(os.environ.get("SPIFFE_CERT_DIR") or "/certs/spiffe", file)


class SpireContext(ssl.SSLContext):
    """Gives every connection the certificate as it is then: SPIRE renews it every hour or sooner.

    A renewed one gets a context of its own, since OpenSSL allows no change to one that connections use.
    """

    def __init__(self, protocol: int) -> None:
        self._lock = threading.Lock()
        self._alpn: list[str] | None = None
        self._version: tuple[int, ...] = ()
        self._current: ssl.SSLContext | None = None
        self._read()

    def wrap_socket(self, *args: Any, **kwargs: Any) -> ssl.SSLSocket:
        return self._read().wrap_socket(*args, **kwargs)

    def wrap_bio(self, *args: Any, **kwargs: Any) -> ssl.SSLObject:
        return self._read().wrap_bio(*args, **kwargs)

    def set_alpn_protocols(self, alpn_protocols: Iterable[str]) -> None:
        self._alpn = list(alpn_protocols)

    def _read(self) -> ssl.SSLContext:
        with self._lock:
            try:
                version = tuple(_locate(file).stat().st_mtime_ns for file in (CERTIFICATE, KEY, BUNDLE))
                if version != self._version:
                    self._current, self._version = self._build(), version
            except OSError as error:
                if self._current is None:
                    folder = _locate("")
                    hint = "on a machine without SPIRE set SPIFFE_MTLS=off"
                    raise RuntimeError(f"no certificate of SPIRE in {folder}; {hint}") from error
                # The files are written one after the other: until they fit together the former certificate stays.
                logger.warning("SPIRE: certificate not renewed yet: %s", error)
            if self._alpn is not None:
                self._current.set_alpn_protocols(self._alpn)
            return self._current

    def _build(self) -> ssl.SSLContext:
        context = ssl.SSLContext(self.protocol)
        context.load_cert_chain(_locate(CERTIFICATE), _locate(KEY))
        context.load_verify_locations(_locate(BUNDLE))
        if self.protocol == ssl.PROTOCOL_TLS_CLIENT:
            # The issuer of the tokens may be a provider on the internet.
            context.load_default_certs()
${
  isChecked
    ? `        else:
            # A caller without a certificate gets in, for the public routes: who may call a route is decided there.
            context.verify_mode = ssl.CERT_OPTIONAL
`
    : ''
}        return context


@lru_cache
def load_client_context() -> ssl.SSLContext:
    """For calls to other services and to the issuer: shows the certificate, trusts SPIRE and the public authorities."""
    return ssl.create_default_context() if is_off() else SpireContext(ssl.PROTOCOL_TLS_CLIENT)


def build_server_options() -> dict[str, Any]:
    """What uvicorn needs to serve HTTPS with the certificate."""
    if is_off():
        logger.warning("SPIFFE_MTLS=off: plain HTTP, and no service can tell who calls it")
        return {}
    context = SpireContext(ssl.PROTOCOL_TLS_SERVER)
${
  isChecked
    ? `    return {"ssl_context_factory": lambda _config, _default: context, "http": SpireProtocol}


@dataclass(frozen=True)
class Peer:
    """The program at the other end of a connection; \`name\` is there for one in the namespace of this app."""

    id: str
    name: str | None


class SpireProtocol(AutoHTTPProtocol):
    """Hands the SPIFFE ID of a connection to its requests: uvicorn itself shows an app no certificate."""

    def connection_made(self, transport: asyncio.Transport) -> None:
        super().connection_made(transport)
        names = (transport.get_extra_info("peercert") or {}).get("subjectAltName", ())
        uris = [value for kind, value in names if kind == "URI"]
        # A certificate with several URIs is not valid (X509-SVID, 5.2).
        if len(uris) == 1 and uris[0].startswith("spiffe://"):
            self.app_state = {**self.app_state, "spiffe_id": uris[0]}


@lru_cache
def _read_namespace() -> str:
    """The part of the ID all apps of this namespace share: spiffe://<trust domain>/ns/<namespace>/sa/"""
    names = x509.load_pem_x509_certificate(_locate(CERTIFICATE).read_bytes()).extensions
    uris = names.get_extension_for_class(x509.SubjectAlternativeName).value
    [own] = uris.get_values_for_type(x509.UniformResourceIdentifier)
    return own.rpartition("/")[0] + "/"


def read_peer(request: Request) -> Peer | None:
    """Who opened the connection of a request, by a certificate SPIRE signed; None without one."""
    spiffe_id = getattr(request.state, "spiffe_id", None)
    if spiffe_id is None or is_off():
        return None
    name = spiffe_id.removeprefix(_read_namespace())
    return Peer(spiffe_id, None if name == "" or "/" in name else name)
`
    : `    return {"ssl_context_factory": lambda _config, _default: context}
`
}`;

const buildBinding = (frontDoor: string | undefined): string => `def _bind_caller(caller: Caller, peer: Peer | None) -> Caller:
    """A token that names a calling service counts only on a connection with the certificate of that service."""
    if caller.service is None or is_off():
        return caller
    if peer is None or caller.service not in (peer.id, peer.name):
        raise jwt.InvalidTokenError("the token names another service than the certificate")
${
  frontDoor === undefined
    ? ''
    : `    if peer.name == FRONT_DOOR:
        return replace(caller, service=None, is_delegated=False)
`
}    return replace(caller, service=peer.name)


def _read_service(peer: Peer | None) -> Caller:
    """A service needs no token: its certificate names it."""
    if peer is None or peer.name is None${frontDoor === undefined ? '' : ' or peer.name == FRONT_DOOR'}:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated", headers={"WWW-Authenticate": "Bearer"})
    return Caller(peer.name, peer.name, False, frozenset(), {"sub": peer.id})


`;

const buildAccessEdits = (frontDoor: string | undefined): [string, string][] => [
  ['from dataclasses import dataclass\n', 'from dataclasses import dataclass, replace\n'],
  ['from fastapi import Depends, HTTPException, status\n', 'from fastapi import Depends, HTTPException, Request, status\n'],
  [
    'from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer\n',
    'from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer\n\nfrom app.spire import Peer, is_off, load_client_context, read_peer\n',
  ],
  [
    '\nbearer = HTTPBearer(bearerFormat="JWT")\n',
    `${frontDoor === undefined ? '' : `# It passes the calls of users on, so its name in a token says that nobody else calls for the user.\nFRONT_DOOR = "${frontDoor}"\n`}\nbearer = HTTPBearer(bearerFormat="JWT", auto_error=False)\n`,
  ],
  ['(jwks_url, timeout=10)', '(jwks_url, timeout=10, ssl_context=load_client_context())'],
  [
    'def read_caller(\n    credentials: Annotated[HTTPAuthorizationCredentials, Depends(bearer)],\n',
    `${buildBinding(frontDoor)}def read_caller(\n    request: Request,\n    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],\n`,
  ],
  [
    '401 without a valid token. Not async: loading the keys waits for the network."""\n',
    '401 without a valid token or certificate. Not async: loading the keys waits for the network."""\n    peer = read_peer(request)\n    if credentials is None:\n        return _read_service(peer)\n',
  ],
  ['        return _build_caller(claims)\n', '        return _bind_caller(_build_caller(claims), peer)\n'],
];

export const isFastapiApp = (ctx: PluginContext, app: App): Promise<boolean> => ctx.workspace.exists(`${app.dir}/app/main.py`);

export async function writeFastapi(ctx: PluginContext, app: App): Promise<void> {
  const access = `${app.dir}/app/access_control.py`;
  const isChecked = await ctx.workspace.exists(access);
  const clients = await readClients(ctx, app);
  await ctx.workspace.write(`${app.dir}/app/spire.py`, buildSpirePy(isChecked));
  await editFile(ctx, `${app.dir}/app/main.py`, [
    ['from app.routes import router\n', 'from app.routes import router\nfrom app.spire import build_server_options\n'],
    // The port of genara/fastapi stays as it is: only the options behind it are new.
    ['    uvicorn.run("app.main:app", host="0.0.0.0", port=int(os.environ.get("PORT", "3020")))\n', '    port = int(os.environ.get("PORT", "3020"))\n    uvicorn.run("app.main:app", host="0.0.0.0", port=port, **build_server_options())\n'],
  ]);
  if (isChecked) await editFile(ctx, access, buildAccessEdits(app.frontDoor));
  if (clients !== undefined) await writeClients(ctx, app, clients, isChecked);
  const requirements = `${app.dir}/requirements.txt`;
  await ctx.workspace.write(requirements, mergePythonRequirements(await ctx.workspace.read(requirements), [SERVER_REQUIREMENT]));
  const readme = `${app.dir}/README.md`;
  const identity = describeIdentity([
    '`python -m app.main` serves HTTPS on the port and takes a renewed certificate over while it runs. `fastapi dev` serves plain HTTP.',
    clients === undefined
      ? 'A call to another service shows the certificate with `load_client_context()` of `app/spire.py`, as `verify=` of httpx.'
      : 'The classes in `app/service_clients` show the certificate to the services they call and to the issuer, so the app has no client secret.',
    ...(isChecked ? describeCallers(app.frontDoor) : []),
  ]);
  await ctx.workspace.write(readme, `${describeTokens((await ctx.workspace.read(readme)) ?? '', isChecked).trimEnd()}\n${identity}`);
  await writeSwitch(ctx, app, isChecked ? ['AUTH_CLIENT_SECRET'] : ['AUTH_CLIENT_SECRET', 'AUTH_TOKEN_URL']);
}
