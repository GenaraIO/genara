/** `src/spire/identity.ts`: the certificate of the app and the names in those of others. */
export const IDENTITY_TS = `import { X509Certificate } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import type { TLSSocket } from 'node:tls';

/** The certificate of this app with its key, and the certificates it trusts. \`version\` changes when SPIRE renews them. */
export type Identity = { cert: Buffer; key: Buffer; ca: Buffer; version: string };

/** The program at the other end of a connection. \`name\` is there for one in the namespace of this app. */
export type Peer = { id: string; name?: string };

// The names the SPIFFE helper beside the app gives its files.
const FILES = { cert: 'fullchain.pem', key: 'privkey.pem', ca: 'bundle.pem' };

/** Off on a machine without SPIRE only: the app then serves plain HTTP and has no name to show to other services. */
export const isSpireOff = (): boolean => process.env.SPIFFE_MTLS === 'off';

const locate = (file: string): string => join(process.env.SPIFFE_CERT_DIR || '/certs/spiffe', file);

export const readVersion = (): string => Object.values(FILES).map((file) => statSync(locate(file)).mtimeMs).join(' ');

export function readIdentity(): Identity {
  try {
    const version = readVersion();
    return { cert: readFileSync(locate(FILES.cert)), key: readFileSync(locate(FILES.key)), ca: readFileSync(locate(FILES.ca)), version };
  } catch (cause) {
    throw new Error(\`no certificate of SPIRE in \${locate('')}; on a machine without SPIRE set SPIFFE_MTLS=off\`, { cause });
  }
}

/** The SPIFFE ID in the names of a certificate; one with several URIs is not valid (X509-SVID, 5.2). */
function findSpiffeId(names: string | undefined): string | undefined {
  const uris = (names ?? '').split(', ').filter((name) => name.startsWith('URI:'));
  return uris.length === 1 && uris[0]!.startsWith('URI:spiffe://') ? uris[0]!.slice('URI:'.length) : undefined;
}

let namespace: string | undefined;

/** The part of the ID all apps of this namespace share: spiffe://<trust domain>/ns/<namespace>/sa/ */
function readNamespace(): string {
  if (namespace === undefined) {
    const id = findSpiffeId(new X509Certificate(readIdentity().cert).subjectAltName);
    if (id === undefined) throw new Error('the certificate of this app has no SPIFFE ID');
    namespace = id.slice(0, id.lastIndexOf('/') + 1);
  }
  return namespace;
}

/** Who opened the connection of a request, by a certificate SPIRE signed; undefined without one. */
export function readPeer(request: IncomingMessage): Peer | undefined {
  const socket = request.socket as TLSSocket;
  // False or missing for a certificate nobody trusted has signed: the server lets such a connection in.
  if (socket.authorized !== true) return undefined;
  const id = findSpiffeId(socket.getPeerCertificate().subjectaltname);
  if (id === undefined) return undefined;
  const name = id.startsWith(readNamespace()) ? id.slice(readNamespace().length) : '';
  return { id, name: name === '' || name.includes('/') ? undefined : name };
}
`;

/** `src/spire/spire-fetch.ts`: fetch with the certificate of the app. */
export const FETCH_TS = `import { Agent, request } from 'node:https';
import { rootCertificates } from 'node:tls';
import { type Identity, isSpireOff, readIdentity, readVersion } from './identity';

type Trust = 'services' | 'issuer';
type Init = { method?: string; headers?: HeadersInit; body?: unknown; signal?: AbortSignal | null };

let agents: { version: string } & Record<Trust, Agent> | undefined;

const buildAgent = (identity: Identity, ca: (Buffer | string)[]): Agent => new Agent({ cert: identity.cert, key: identity.key, ca, keepAlive: true });

/** The connections with the current certificate. Those with an earlier one end when they are idle. */
function pickAgent(trust: Trust): Agent {
  if (agents === undefined || agents.version !== readVersion()) {
    const identity = readIdentity();
    const former = agents;
    agents = {
      version: identity.version,
      services: buildAgent(identity, [identity.ca]),
      // The issuer may be a service of the cluster or a provider on the internet.
      issuer: buildAgent(identity, [identity.ca, ...rootCertificates]),
    };
    for (const agent of former ? [former.services, former.issuer] : []) {
      for (const socket of Object.values(agent.freeSockets).flat()) socket?.destroy();
    }
  }
  return agents[trust];
}

function send(url: string, init: Init, trust: Trust): Promise<Response> {
  if (isSpireOff() || !url.startsWith('https:')) return fetch(url, init as RequestInit);
  const body = init.body === undefined || init.body === null ? undefined : String(init.body);
  const headers = new Headers(init.headers);
  if (body !== undefined) headers.set('content-length', String(Buffer.byteLength(body)));
  if (init.body instanceof URLSearchParams && !headers.has('content-type')) headers.set('content-type', 'application/x-www-form-urlencoded');
  return new Promise((resolve, reject) => {
    const options = { method: init.method ?? 'GET', headers: Object.fromEntries(headers), agent: pickAgent(trust), signal: init.signal ?? undefined };
    const call = request(url, options, (answer) => {
      const chunks: Buffer[] = [];
      answer.on('data', (chunk: Buffer) => chunks.push(chunk));
      answer.on('error', reject);
      answer.on('end', () => {
        const status = answer.statusCode!;
        const fields = Object.entries(answer.headers).flatMap(([name, value]) => [value ?? []].flat().map((item): [string, string] => [name, item]));
        // A Response refuses a body for these.
        resolve(new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks), { status, headers: fields }));
      });
    });
    call.on('error', reject);
    call.end(body);
  });
}

/** Calls another service: its certificate has to be from SPIRE and for the host of the address. */
export const fetchService = (url: string, init: Init = {}): Promise<Response> => send(url, init, 'services');

/** Calls the issuer of the tokens, which may have a certificate of a public authority. */
export const fetchIssuer = ((input: string | URL | Request, init?: RequestInit) => send(input instanceof Request ? input.url : String(input), init ?? {}, 'issuer')) as typeof fetch;
`;

/** `src/spire/spire.module.ts`: TLS with the certificate, also after SPIRE renewed it. */
export const MODULE_TS = `import type { Server } from 'node:https';
import { Logger, Module, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { isSpireOff, readIdentity, readVersion } from './identity';

const CHECK_MS = 30_000;

/**
 * What the server of the app needs for TLS. A caller without a certificate gets in, for the public routes: who may call a
 * route is decided there.
 */
export function readServerOptions() {
  if (isSpireOff()) return undefined;
  const { cert, key, ca } = readIdentity();
  return { cert, key, ca, requestCert: true, rejectUnauthorized: false };
}

/** Hands a renewed certificate to the running server; without it the app would show an expired one after an hour. */
@Module({})
export class SpireModule implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Spire');
  private timer?: NodeJS.Timeout;
  private version = '';

  constructor(private readonly host: HttpAdapterHost) {}

  onApplicationBootstrap(): void {
    if (isSpireOff()) {
      this.logger.warn('SPIFFE_MTLS=off: plain HTTP, and no service can tell who calls it');
      return;
    }
    this.version = readVersion();
    this.timer = setInterval(() => this.renew(), CHECK_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  private renew(): void {
    try {
      if (readVersion() === this.version) return;
      const { cert, key, ca, version } = readIdentity();
      (this.host.httpAdapter.getHttpServer() as Server).setSecureContext({ cert, key, ca });
      this.version = version;
      this.logger.log('certificate renewed');
    } catch (error) {
      // The files are written one after the other: the next check finds all of them.
      this.logger.warn(\`certificate not renewed yet: \${error instanceof Error ? error.message : String(error)}\`);
    }
  }
}
`;

/** `src/spire/caller.provider.ts`: the caller by its certificate, and by its token where it has one. */
export const buildCallerProvider = (frontDoor: string | undefined): string => `import { type ExecutionContext, Injectable } from '@nestjs/common';
import { AuthenticationError, type AuthenticationResult, type JwtClaims } from '@nestjs/authentication';
import { type Caller, TokenProvider } from '../access-control/token.provider';
import { isSpireOff, readPeer } from './identity';
${
  frontDoor === undefined
    ? ''
    : `
// It passes the calls of users on, so its name in a token says that nobody else calls for the user.
const FRONT_DOOR = '${frontDoor}';
`
}
/**
 * Knows a service by its certificate, with or without a token. A token that names a calling service is good on a
 * connection of that service only, so nobody else can use one that got lost.
 */
@Injectable()
export class CallerProvider extends TokenProvider {
  override async authenticate(context: ExecutionContext): Promise<AuthenticationResult<Caller, JwtClaims> | null> {
    const result = await super.authenticate(context);
    if (isSpireOff()) return result;
    const peer = readPeer(context.switchToHttp().getRequest());
    if (result === null) {
      if (peer?.name === undefined${frontDoor === undefined ? '' : ' || peer.name === FRONT_DOOR'}) return null;
      return { user: { id: peer.name, service: peer.name, isDelegated: false, roles: [], claims: { sub: peer.id } } };
    }
    const caller = result.user;
    if (caller.service === undefined) return result;
    if (peer === undefined || (caller.service !== peer.id && caller.service !== peer.name)) {
      throw new AuthenticationError('the token names another service than the certificate');
    }
    caller.service = peer.name;
${
  frontDoor === undefined
    ? ''
    : `    if (peer.name === FRONT_DOOR) {
      caller.service = undefined;
      caller.isDelegated = false;
    }
`
}    return result;
  }
}
`;

/** `src/service-clients/service-tokens.ts` of an app that makes calls for its users; `hasOwnCalls`: it makes others as itself. */
export const buildServiceTokens = (clientId: string, hasOwnCalls: boolean): string => `import { Injectable } from '@nestjs/common';
import { AuthenticationContext } from '@nestjs/authentication';
import { OAuth2Client, type OAuth2Token } from '@badgateway/oauth2-client';
import { type Caller, readToken } from '../access-control/token.provider';
import { fetchIssuer } from '../spire/spire-fetch';

function readTokenUrl(): string {
  const url = process.env.AUTH_TOKEN_URL;
  if (!url) throw new Error('AUTH_TOKEN_URL is not set: this app exchanges the tokens of its callers there');
  return url;
}

/** The tokens this app shows to other services beside its certificate, each good for one of them only. */
@Injectable()
export class ServiceTokens {
  // No secret: the issuer knows this app by its certificate (RFC 8705).
  private readonly client = new OAuth2Client({ clientId: '${clientId}', tokenEndpoint: readTokenUrl(), fetch: fetchIssuer });
  // Kept per request: the tokens of a caller are gone with the request it came with.
  private readonly exchanged = new WeakMap<Caller, Map<string, Promise<OAuth2Token>>>();

  constructor(private readonly authentication: AuthenticationContext<Caller>) {}

  /** In a request of a user: a token that names the user and this app. Else undefined: the certificate says who calls. */
  async getToken(audience: string): Promise<string | undefined> {
    const caller = this.authentication.user;
    if (caller === null || (caller.service !== undefined && !caller.isDelegated)) return undefined;
    const tokens = this.exchanged.get(caller) ?? new Map<string, Promise<OAuth2Token>>();
    this.exchanged.set(caller, tokens);
    let token = tokens.get(audience);
    if (token === undefined) {
      token = this.client.tokenExchange({
        subjectToken: readToken(caller),
        subjectTokenType: 'urn:ietf:params:oauth:token-type:access_token',
        audience,
      });
      tokens.set(audience, token);
      token.catch(() => tokens.delete(audience));
    }
    return (await token).accessToken;
  }
${
  hasOwnCalls
    ? `
  /** For a call no route makes, only a function: this app is the one that acts, and its certificate says so. */
  getOwnToken(_audience: string): Promise<undefined> {
    return Promise.resolve(undefined);
  }
`
    : ''
}}
`;

/** The same file of an app that makes no call for a user. */
export const CERTIFICATE_ONLY_TOKENS = `import { Injectable } from '@nestjs/common';

/** This app makes no call for a user: its certificate alone says who calls. */
@Injectable()
export class ServiceTokens {
  getToken(_audience: string): Promise<undefined> {
    return Promise.resolve(undefined);
  }
}
`;
