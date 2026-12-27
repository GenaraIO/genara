import { type AppUnit, HELPERS, type PluginContext, rendersService } from '@genara-io/plugin-sdk';
import type { AppPlan } from './resources/plan-app.js';
import { asksForToken, listRouteAccess, type RouteAccess } from './route-access.js';

/** The access of every route of an app, by endpoint. */
export type AccessPlan = Map<string, RouteAccess>;

/** The variables an app with an access check reads: where its tokens come from. */
export const ACCESS_VARIABLES = [
  { name: 'AUTH_ISSUER', description: 'The issuer of the access tokens, exactly as their claim iss names it.' },
  { name: 'AUTH_JWKS_URL', description: 'The address of the public keys of the issuer (JWKS).' },
];

/** The access of the routes of an app, or undefined when none of them asks for a token. */
export function planAccess(ctx: PluginContext, unit: AppUnit, plan: AppPlan): AccessPlan | undefined {
  const all = new Map(unit.serviceIds.flatMap((id) => [...listRouteAccess(ctx, id)]));
  // In a workload an endpoint no connection from outside reaches has no route to check.
  const access: AccessPlan = new Map(plan.resources.flatMap((resource) => resource.routes).map(({ id }) => [id, all.get(id)!]));
  return asksForToken(access.values()) ? access : undefined;
}

/** Whether an app of another framework, such as genara/fastapi, checks its callers: its plugin says so in the manifest. */
export const isCheckedElsewhere = (ctx: PluginContext, unit: AppUnit): boolean =>
  unit.serviceIds.some((id) => {
    const isEnforced = ctx.plugins.all().some(({ manifest }) => manifest.id !== 'genara/nestjs' && manifest.contributes.enforcesAccess?.includes('ROLE') === true && rendersService(ctx, manifest.id, id));
    return isEnforced && asksForToken(listRouteAccess(ctx, id).values());
  });

const MODULE = `import { Module } from '@nestjs/common';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { CallerPolicy } from './allow-callers';
import { TokenProvider } from './token.provider';

/** Checks every route of the app: a token first, then who may call. A route without a rule of its own is closed. */
@Module({
  // In this order: the first guard reads the caller off the token, the second one asks what it may do.
  imports: [AuthenticationModule.forRoot({}), AuthorizationModule.forRoot()],
  providers: [TokenProvider, CallerPolicy],
})
export class AccessControlModule {}
`;

const ALLOW_CALLERS = `import { Can, Policy } from '@nestjs/authorization';
import type { Caller } from './token.provider';

/** The callers of a route: a token with one of the roles, or the token of one of the services. */
export type AllowedCallers = { roles?: string[]; services?: string[] };

@Policy()
export class CallerPolicy {
  call(caller: Caller | null, allowed: AllowedCallers): boolean {
    if (caller === null) return false;
    if (caller.service !== undefined && allowed.services?.includes(caller.service)) return true;
    // A service that calls for a user has no more rights than its own: the roles are those of the user.
    if (caller.isDelegated) return false;
    return caller.roles.some((role) => allowed.roles?.includes(role) === true);
  }
}

export const AllowCallers = (allowed: AllowedCallers): MethodDecorator => Can(CallerPolicy, 'call', () => [allowed]);

/** Any caller with a valid token. */
export const AllowSignedIn = (): MethodDecorator => Can.Anyone();
`;

const ISSUER_KEYS = `import type { KeyObject } from 'node:crypto';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { JwksClient, type JwksClientOptions, JwtError } from '@nestjs/authentication';

/** How long an app without any key waits after a failed load; the library alone would wait as long as for an unknown key. */
const RETRY_MS = 1_000;

/** The public keys of the issuer. */
export class IssuerKeys extends JwksClient {
  private readonly logger = new Logger(IssuerKeys.name);
  private client: JwksClient;
  private loading?: Promise<unknown>;
  private failedAt?: number;

  constructor(
    url: string,
    private readonly settings: JwksClientOptions = {},
  ) {
    super(url, settings);
    this.client = new JwksClient(url, settings);
  }

  override async getKey(header: Parameters<JwksClient['getKey']>[0]): Promise<KeyObject> {
    if (this.failedAt !== undefined && this.readTime() - this.failedAt >= RETRY_MS) {
      // It fails only while it has no key, so a new client loses none.
      this.client = new JwksClient(this.uri, this.settings);
      this.failedAt = undefined;
    }
    const client = this.client;
    const count = client.fetchCount;
    const key = client.getKey(header);
    // A call that loads the keys has counted up by now, before its first await.
    const isLoading = client.fetchCount > count;
    if (isLoading) this.loading = key.catch(() => undefined);
    try {
      return await key.catch(async (error: unknown) => {
        if (!(error instanceof JwtError)) throw error;
        // The library refuses an unknown key also while another request loads the keys that may hold it.
        await this.loading;
        return client.getKey(header);
      });
    } catch (error) {
      if (error instanceof JwtError) throw error;
      if (isLoading) {
        this.failedAt = this.readTime();
        this.logger.error(error);
      }
      // No fault of the caller, so no 401.
      throw new ServiceUnavailableException('The issuer of the tokens does not answer', { cause: error });
    }
  }

  private readTime(): number {
    return this.settings.now?.() ?? Date.now();
  }
}

export function readIssuerKeys(): IssuerKeys {
  const url = process.env.AUTH_JWKS_URL;
  if (!url) throw new Error('AUTH_JWKS_URL is not set: the address of the public keys of the issuer');
  return new IssuerKeys(url);
}
`;

const buildTokenProvider = (audience: string, isTokenKept: boolean): string => `import { ${isTokenKept ? 'type ExecutionContext, ' : ''}Injectable } from '@nestjs/common';
import { ${isTokenKept ? 'type AuthenticationResult, ' : ''}AuthenticationRegistry, JwtBearerProvider, type JwtClaims } from '@nestjs/authentication';
import { readIssuerKeys } from './issuer-keys';

/** Who calls, read off a valid token; a handler takes it with @CurrentUser(). */
export type Caller = {
  /** The user, or the calling service when it calls for nobody. */
  id: string;
  /** The name of the service that calls. */
  service?: string;
  /** The service calls for the user \`id\`, whose roles these are. */
  isDelegated: boolean;
  roles: string[];
  claims: JwtClaims;
};
${
  isTokenKept
    ? `
// Beside the caller and not in it, so that no log and no answer shows the token.
const tokens = new WeakMap<Caller, string>();

/** The token a caller came with, to exchange it for one of another service. */
export function readToken(caller: Caller): string {
  const token = tokens.get(caller);
  if (token === undefined) throw new Error('this caller came without a token');
  return token;
}
`
    : ''
}
const readText = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);

@Injectable()
export class TokenProvider extends JwtBearerProvider<Caller> {
  constructor(registry: AuthenticationRegistry) {
    super({
      jwks: readIssuerKeys(),
      issuer: process.env.AUTH_ISSUER,
      audience: '${audience}',
      clockTolerance: '30s',
      required: ['exp', 'sub'],
    });
    registry.registerProvider(this);
  }

${
  isTokenKept
    ? `  override async authenticate(context: ExecutionContext): Promise<AuthenticationResult<Caller, JwtClaims> | null> {
    const result = await super.authenticate(context);
    if (result) tokens.set(result.user, this.header(context, 'authorization')!.slice('Bearer '.length).trim());
    return result;
  }

`
    : ''
}  protected validate(claims: JwtClaims): Caller | null {
    const id = claims.sub!;
    const roles = Array.isArray(claims.roles) ? claims.roles.filter((role): role is string => typeof role === 'string') : [];
    if (claims.act !== undefined) {
      // A service calls for the subject. Only the outermost actor counts, those inside it are history (RFC 8693, 4.1).
      const act = claims.act as { client_id?: unknown; sub?: unknown } | null;
      const service = readText(act?.client_id) ?? readText(act?.sub);
      return service === undefined ? null : { id, service, isDelegated: true, roles, claims };
    }
    // The token of a user names the app it signed in with as client_id too: only a service is its own subject (RFC 9068, 2.2).
    return { id, service: claims.client_id === id ? id : undefined, isDelegated: false, roles, claims };
  }
}
`;

/** The files of the check, by path below the app. */
export const accessControlFiles = (unit: AppUnit, isTokenKept: boolean): [string, string][] => [
  ['src/access-control/access-control.module.ts', MODULE],
  ['src/access-control/allow-callers.ts', ALLOW_CALLERS],
  ['src/access-control/issuer-keys.ts', ISSUER_KEYS],
  ['src/access-control/token.provider.ts', buildTokenProvider(HELPERS.kebab(unit.name), isTokenKept)],
];

/** The section of the README about tokens. */
export const describeTokens = (unit: AppUnit): string => `
## Who may call

The connections of the model decide who may call a route, and \`src/access-control\` checks it: 401 without a valid token, 403
for a caller the route does not name, 503 while the issuer does not answer and no key is known. A caller sends
\`Authorization: Bearer <access token>\`. The token needs:

- a signature (RS256 or ES256) by a key of \`AUTH_JWKS_URL\`, and \`iss\` equal to \`AUTH_ISSUER\`: the app does not start without both
- \`aud\` with \`${HELPERS.kebab(unit.name)}\`, \`exp\` and \`sub\`
- \`roles\`, a list of names, for a route that asks for a role
- for a route that asks for a service: \`sub\` and \`client_id\`, both the name of the calling service. When it calls for a user,
  \`sub\` is the user and \`act\` holds the service in \`client_id\` or \`sub\` (RFC 8693); the roles of the user then open nothing

A handler reads the caller with \`@CurrentUser()\` of \`@nestjs/authentication\`.
`;
