import type { ServiceClass } from './locate.js';
import type { RouteAccess } from './route-access.js';

/** The class genara/nestjs writes into an app that checks its callers; it reads a caller off a token. */
export const TOKEN_PROVIDER: ServiceClass = { module: 'access-control/token.provider', className: 'TokenProvider' };

/** `src/server/access.ts`: the check of the NestJS app for the pages and routes that reach its services without a controller. */
export const ACCESS_TS = `import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { AuthenticationError } from '@nestjs/authentication';
import { type AllowedCallers, CallerPolicy } from '../access-control/allow-callers';
import type { Caller, TokenProvider } from '../${TOKEN_PROVIDER.module}';
import { getService } from './app';

const policy = new CallerPolicy();

/**
 * Who calls, read off the token in the headers. Pages and route handlers call the services directly, so no guard of the
 * NestJS app runs for them: each asks here before it calls one. Without \`allowed\` any valid token will do.
 */
export async function checkCaller(headers: Headers, allowed?: AllowedCallers): Promise<Caller> {
  const provider = await getService<TokenProvider>(${JSON.stringify(TOKEN_PROVIDER.module)});
  const context = new ExecutionContextHost([{ headers: Object.fromEntries(headers) }]);
  const result = await provider.authenticate(context).catch((error: unknown) => {
    // An issuer that does not answer stays an error of its own: no fault of the caller.
    throw error instanceof AuthenticationError ? new UnauthorizedException(error.message) : error;
  });
  if (!result) throw new UnauthorizedException('This route asks for a token');
  if (allowed && !policy.call(result.user, allowed)) throw new ForbiddenException('This caller may not call this route');
  return result.user;
}
`;

/** The statement that checks the caller, `headers` being the expression that reads the headers; a public route has none. */
export function buildCheck(access: RouteAccess | undefined, headers: string): string | undefined {
  if (access === undefined || access.kind === 'public') return undefined;
  if (access.kind === 'signedIn') return `await checkCaller(${headers});`;
  const lists = access.kind === 'closed' ? [] : ([['roles', access.roles], ['services', access.services]] as const).filter(([, names]) => names.length > 0);
  const fields = lists.map(([key, names]) => `${key}: ${JSON.stringify(names)}`).join(', ');
  return `await checkCaller(${headers}, ${fields === '' ? '{}' : `{ ${fields} }`});`;
}
