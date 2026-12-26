import { type AppUnit, collectProtectedEndpoints, HELPERS, type PluginContext } from '@genara-io/plugin-sdk';
import type { AppPlan } from './resources/plan-app.js';

/** Who may call a route, as the connections of the model say it. */
export type RouteAccess = { kind: 'public' } | { kind: 'signedIn' } | { kind: 'callers'; roles: string[]; services: string[] } | { kind: 'closed' };

/** The access of every route of an app, by endpoint. */
export type AccessPlan = Map<string, RouteAccess>;

/** The variables an app with an access check reads: where its tokens come from. */
export const ACCESS_VARIABLES = [
  { name: 'AUTH_ISSUER', description: 'The issuer of the access tokens, exactly as their claim iss names it.' },
  { name: 'AUTH_JWKS_URL', description: 'The address of the public keys of the issuer (JWKS).' },
];

/**
 * The access of the routes of an app, or undefined when no route asks for a role or a signed-in caller. Such an app stays
 * without a check, also when other services call it: a program on one machine, such as a local tool, has no issuer.
 */
export function planAccess(ctx: PluginContext, unit: AppUnit, plan: AppPlan): AccessPlan | undefined {
  const rules = new Map(unit.serviceIds.flatMap((id) => collectProtectedEndpoints(ctx.specData, id)).map((rule) => [rule.endpointId, rule]));
  const access: AccessPlan = new Map();
  let isChecked = false;
  for (const { id } of plan.resources.flatMap((resource) => resource.routes)) {
    const rule = rules.get(id);
    if (rule === undefined) access.set(id, { kind: 'public' });
    else if (rule.authenticated) access.set(id, { kind: 'signedIn' });
    else if (rule.roles.length + rule.actors.length > 0) access.set(id, { kind: 'callers', roles: rule.roles, services: rule.actors.map(HELPERS.kebab) });
    else access.set(id, { kind: 'closed' });
    if (rule && (rule.authenticated || rule.roles.length > 0)) isChecked = true;
  }
  return isChecked ? access : undefined;
}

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
    return caller.roles.some((role) => allowed.roles?.includes(role) === true);
  }
}

export const AllowCallers = (allowed: AllowedCallers): MethodDecorator => Can(CallerPolicy, 'call', () => [allowed]);

/** Any caller with a valid token. */
export const AllowSignedIn = (): MethodDecorator => Can.Anyone();
`;

const buildTokenProvider = (audience: string): string => `import { Injectable } from '@nestjs/common';
import { AuthenticationRegistry, JwtBearerProvider, type JwtClaims } from '@nestjs/authentication';

/** Who calls, read off a valid token; a handler takes it with @CurrentUser(). */
export type Caller = {
  id: string;
  /** The name of the calling service, only when the token is its own and not that of a user. */
  service?: string;
  roles: string[];
  claims: JwtClaims;
};

@Injectable()
export class TokenProvider extends JwtBearerProvider<Caller> {
  constructor(registry: AuthenticationRegistry) {
    super({
      jwks: process.env.AUTH_JWKS_URL,
      issuer: process.env.AUTH_ISSUER,
      audience: '${audience}',
      clockTolerance: '30s',
      required: ['exp', 'sub'],
    });
    registry.registerProvider(this);
  }

  protected validate(claims: JwtClaims): Caller {
    const id = claims.sub!;
    const roles = Array.isArray(claims.roles) ? claims.roles.filter((role): role is string => typeof role === 'string') : [];
    // The token of a user names the app it signed in with as client_id too: only a service is its own subject (RFC 9068, 2.2).
    return { id, service: claims.client_id === id ? id : undefined, roles, claims };
  }
}
`;

/** The files of the check, by path below the app. */
export const accessControlFiles = (unit: AppUnit): [string, string][] => [
  ['src/access-control/access-control.module.ts', MODULE],
  ['src/access-control/allow-callers.ts', ALLOW_CALLERS],
  ['src/access-control/token.provider.ts', buildTokenProvider(HELPERS.kebab(unit.name))],
];

/** Who may call, for a line of the README: `role admin or service billing`. */
export function describeAccess(access: RouteAccess): string {
  if (access.kind === 'public') return 'open to anyone';
  if (access.kind === 'signedIn') return 'any valid token';
  if (access.kind === 'closed') return 'closed, no connection lets anyone in';
  return [...access.roles.map((role) => `role \`${role}\``), ...access.services.map((service) => `service \`${service}\``)].join(' or ');
}

/** The section of the README about tokens. */
export const describeTokens = (unit: AppUnit): string => `
## Who may call

The connections of the model decide who may call a route, and \`src/access-control\` checks it: 401 without a valid token, 403
for a caller the route does not name. A caller sends \`Authorization: Bearer <access token>\`. The token needs:

- a signature (RS256 or ES256) by a key of \`AUTH_JWKS_URL\`, and \`iss\` equal to \`AUTH_ISSUER\`: the app does not start without both
- \`aud\` with \`${HELPERS.kebab(unit.name)}\`, \`exp\` and \`sub\`
- \`roles\`, a list of names, for a route that asks for a role
- \`sub\` and \`client_id\`, both the name of the calling service, for a route that asks for a service

A handler reads the caller with \`@CurrentUser()\` of \`@nestjs/authentication\`.
`;
