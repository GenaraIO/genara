import { applyModuleRegistration, HELPERS, type PluginContext } from '@genara-io/plugin-sdk';
import { type App, describeCallers, describeIdentity, editFile, writeSwitch } from './edit.js';
import { buildCallerProvider, buildServiceTokens, CERTIFICATE_ONLY_TOKENS, FETCH_TS, IDENTITY_TS, MODULE_TS } from './nestjs-files.js';

const at = (app: App, path: string): string => `${app.dir}/${path}`;

async function writeMain(ctx: PluginContext, app: App): Promise<void> {
  await ctx.workspace.write(at(app, 'src/spire/spire.module.ts'), MODULE_TS);
  await editFile(ctx, at(app, 'src/main.ts'), [
    ["import { AppModule } from './app.module';\n", "import { AppModule } from './app.module';\nimport { readServerOptions } from './spire/spire.module';\n"],
    ['NestFactory.create(AppModule)', 'NestFactory.create(AppModule, { httpsOptions: readServerOptions() })'],
  ]);
  const path = at(app, 'src/app.module.ts');
  const source = (await ctx.workspace.read(path))!;
  const result = applyModuleRegistration({ path, source }, 'imports', [{ symbol: 'SpireModule', from: './spire/spire.module' }]);
  if (result.skipped.length > 0) throw new Error(`${path}: ${result.skipped.join(', ')}`);
  await ctx.workspace.write(path, result.source);
}

async function writeAccess(ctx: PluginContext, app: App, isServer: boolean): Promise<void> {
  // The issuer is asked for its keys with the certificate of the app.
  await editFile(ctx, at(app, 'src/access-control/issuer-keys.ts'), [
    [" } from '@nestjs/authentication';\n", " } from '@nestjs/authentication';\nimport { fetchIssuer } from '../spire/spire-fetch';\n"],
    ['new IssuerKeys(url)', 'new IssuerKeys(url, { fetch: fetchIssuer })'],
  ]);
  if (!isServer) return;
  await ctx.workspace.write(at(app, 'src/spire/caller.provider.ts'), buildCallerProvider(app.frontDoor));
  await editFile(ctx, at(app, 'src/access-control/access-control.module.ts'), [
    ["import { TokenProvider } from './token.provider';\n", "import { CallerProvider } from '../spire/caller.provider';\n"],
    ['providers: [TokenProvider, CallerPolicy]', 'providers: [CallerProvider, CallerPolicy]'],
  ]);
}

/** Lets the calls to other services show the certificate, and the token exchange as well; says whether a call goes on for a user, and whether another one does not. */
async function writeClients(ctx: PluginContext, app: App, isCallerKnown: boolean): Promise<{ isUserNamed: boolean; hasOwnCalls: boolean }> {
  const path = at(app, 'src/service-clients/call-service.ts');
  await editFile(ctx, path, [
    ["import { HttpException, Logger } from '@nestjs/common';\n", "import { HttpException, Logger } from '@nestjs/common';\nimport { fetchService } from '../spire/spire-fetch';\n"],
    ['getToken?: () => Promise<string>)', 'getToken?: () => Promise<string | undefined>)'],
    ["    headers.set('authorization', `Bearer ${token}`);", "    if (token !== undefined) headers.set('authorization', `Bearer ${token}`);"],
    ['response = await fetch(', 'response = await fetchService('],
  ]);
  const tokens = at(app, 'src/service-clients/service-tokens.ts');
  const source = await ctx.workspace.read(tokens);
  if (source === null) return { isUserNamed: false, hasOwnCalls: false };
  // Without a call for a user genara/nestjs writes no exchange, also in an app that checks its callers.
  const isUserNamed = isCallerKnown && source.includes('.tokenExchange(');
  const hasOwnCalls = source.includes('\n  getOwnToken(');
  await ctx.workspace.write(tokens, isUserNamed ? buildServiceTokens(HELPERS.kebab(app.name), hasOwnCalls) : CERTIFICATE_ONLY_TOKENS);
  if (!isUserNamed) await dropTokenPackage(ctx, app);
  return { isUserNamed, hasOwnCalls };
}

async function dropTokenPackage(ctx: PluginContext, app: App): Promise<void> {
  const path = at(app, 'package.json');
  const { dependencies, ...rest } = JSON.parse((await ctx.workspace.read(path))!) as { dependencies: Record<string, string> };
  const kept = Object.fromEntries(Object.entries(dependencies).filter(([name]) => name !== '@badgateway/oauth2-client'));
  await ctx.workspace.write(path, `${JSON.stringify(Object.fromEntries(Object.keys({ ...rest, dependencies }).map((key) => [key, key === 'dependencies' ? kept : (rest as Record<string, unknown>)[key]])), null, 2)}\n`);
}

/** What the README and .env-example say about the secret this plugin makes needless. */
async function writeDocs(ctx: PluginContext, app: App, hasAccess: boolean, isServer: boolean, { isUserNamed, hasOwnCalls }: { isUserNamed: boolean; hasOwnCalls: boolean }): Promise<void> {
  const readme = at(app, 'README.md');
  const text = (await ctx.workspace.read(readme))!;
  // The paragraph of genara/nestjs on tokens for other services, up to the empty line after it or the end.
  const paragraph = /\nA service that checks its callers gets a token from `AUTH_TOKEN_URL`[^]*?\n(?=\n|$)/;
  const own = isUserNamed
    ? `
A service that checks its callers knows this app by its certificate. While a request of a user is handled, the token of the user
is exchanged at \`AUTH_TOKEN_URL\` for one of the other service (RFC 8693), which names the user in \`sub\` and this app in \`act\`.
${hasOwnCalls ? 'What only functions call gets no token: this app calls as itself.\n' : ''}`
    : '\nA service that checks its callers knows this app by its certificate.\n';
  const identity = describeIdentity([
    ...(isServer ? ['The app serves HTTPS on its port and takes a renewed certificate over while it runs.'] : ['Next.js serves the app, and its server has no TLS: callers reach it by plain HTTP and are known by their token only.']),
    'It shows the certificate to the services it calls and to the issuer, so it has no client secret.',
    ...(hasAccess && isServer ? describeCallers(app.frontDoor) : []),
  ]);
  await ctx.workspace.write(readme, `${text.replace(paragraph, () => own).trimEnd()}\n${identity}`);
  await writeSwitch(ctx, app, isUserNamed ? ['AUTH_CLIENT_SECRET'] : ['AUTH_CLIENT_SECRET', 'AUTH_TOKEN_URL']);
}

export const isNestjsApp = async (ctx: PluginContext, app: App): Promise<boolean> => (await ctx.workspace.read(at(app, 'src/main.ts')))?.includes('NestFactory') === true;

/** Returns whether the app serves HTTPS: one Next.js runs does not, and its pages read a caller off the headers alone. */
export async function writeNestjs(ctx: PluginContext, app: App): Promise<boolean> {
  const isServer = !(await ctx.workspace.exists(at(app, 'next.config.mjs')));
  const hasAccess = await ctx.workspace.exists(at(app, 'src/access-control/token.provider.ts'));
  const hasClients = await ctx.workspace.exists(at(app, 'src/service-clients/call-service.ts'));
  if (!isServer && !hasAccess && !hasClients) return false;
  await ctx.workspace.write(at(app, 'src/spire/identity.ts'), IDENTITY_TS);
  if (hasAccess || hasClients) await ctx.workspace.write(at(app, 'src/spire/spire-fetch.ts'), FETCH_TS);
  if (isServer) await writeMain(ctx, app);
  if (hasAccess) await writeAccess(ctx, app, isServer);
  const calls = hasClients ? await writeClients(ctx, app, hasAccess) : { isUserNamed: false, hasOwnCalls: false };
  await writeDocs(ctx, app, hasAccess, isServer, calls);
  return isServer;
}
