import { buildAppGraph, buildAppUnits, definePlugin, type PluginContext } from '@genara-io/plugin-sdk';
import { type App, editFile } from './edit.js';
import { isFastapiApp, writeFastapi } from './fastapi.js';
import { isGinApp, writeGin } from './gin.js';
import { isNestjsApp, writeNestjs } from './nestjs.js';
import { isSpringBootApp, writeSpringBoot } from './spring-boot.js';

const ENVOY = 'genara/envoy';
const HELM = 'genara/helm';
const COMPOSE = 'genara/docker-compose';
const EDGE_VALUES = 'deployment-config/app/values-edge.yaml';
const COMPOSE_FILE = 'deployment-config/compose/docker-compose.yaml';

/** The front door by the name Envoy runs under, undefined without one. */
async function readFrontDoor(ctx: PluginContext): Promise<string | undefined> {
  if (!ctx.plugins.has(ENVOY)) return undefined;
  // The value of `  frontDoor: edge-proxy`, a name of lowercase letters, digits and dashes.
  return /^ {2}frontDoor: ([a-z0-9-]+)$/m.exec((await ctx.workspace.read(EDGE_VALUES)) ?? '')?.[1];
}

/** Gives an app the certificate; returns whether it serves HTTPS then, undefined for a framework this plugin does not know. */
async function writeApp(ctx: PluginContext, app: App): Promise<boolean | undefined> {
  if (await isNestjsApp(ctx, app)) return writeNestjs(ctx, app);
  if (await isFastapiApp(ctx, app)) await writeFastapi(ctx, app);
  else if (await isGinApp(ctx, app)) await writeGin(ctx, app);
  else if (await isSpringBootApp(ctx, app)) await writeSpringBoot(ctx, app);
  else return undefined;
  return true;
}

/** Envoy shows its certificate to these apps and checks theirs. */
async function writeEdge(ctx: PluginContext, names: string[]): Promise<void> {
  if (!ctx.plugins.has(ENVOY) || !(await ctx.workspace.exists(EDGE_VALUES))) return;
  await editFile(ctx, EDGE_VALUES, [['  mtlsBackends: []\n', `  mtlsBackends: [${names.join(', ')}]\n`]]);
}

/** Without Envoy the routes of the chart lead from the gateway straight to the apps, and the gateway speaks plain HTTP. */
function warnOfPlainRoutes(ctx: PluginContext, names: string[]): void {
  if (!ctx.plugins.has(HELM) || ctx.plugins.has(ENVOY)) return;
  const exposed = buildAppGraph(ctx).workloads.filter(({ name, exposed }) => exposed && names.includes(name)).map(({ name }) => name);
  if (exposed.length > 0) ctx.log('warn', `${exposed.join(', ')}: the gateway cannot reach them, it speaks plain HTTP and they serve HTTPS; add genara/envoy, which shows its certificate to them`);
}

/** Compose runs on one machine without SPIRE: each of the apps gets the switch below its port. */
async function writeCompose(ctx: PluginContext, names: Set<string>): Promise<void> {
  const source = ctx.plugins.has(COMPOSE) ? await ctx.workspace.read(COMPOSE_FILE) : null;
  if (source === null) return;
  let service = '';
  const lines = source.split('\n').flatMap((line) => {
    // A service of the file: two spaces, its name and a colon.
    service = /^ {2}(\S.*):$/.exec(line)?.[1] ?? service;
    // The port in its environment, the first variable genara/docker-compose writes.
    return names.has(service) && /^ {6}PORT: /.test(line) ? [line, '      SPIFFE_MTLS: "off"'] : [line];
  });
  await ctx.workspace.write(COMPOSE_FILE, lines.join('\n'));
}

export default definePlugin({
  async apply(ctx) {
    const frontDoor = await readFrontDoor(ctx);
    const secured: string[] = [];
    const plain: string[] = [];
    const unknown: string[] = [];
    for (const { name, dir } of buildAppUnits(ctx)) {
      const isSecured = await writeApp(ctx, { name, dir, frontDoor });
      (isSecured === undefined ? unknown : isSecured ? secured : plain).push(name);
    }
    if (plain.length > 0) ctx.log('warn', `${plain.join(', ')}: served by Next.js, whose server has no TLS; other services cannot call it with their certificate`);
    if (unknown.length > 0) ctx.log('warn', `${unknown.join(', ')}: not an app of genara/nestjs, genara/fastapi, genara/gin or genara/spring-boot, so it does not use its certificate`);
    if (secured.length + plain.length === 0) return;
    if (secured.length > 0) {
      warnOfPlainRoutes(ctx, secured);
      await writeEdge(ctx, secured);
    }
    await writeCompose(ctx, new Set([...secured, ...plain]));
    ctx.log('info', `${secured.length} app(s) serve HTTPS with the certificate of SPIRE and need no client secret`);
  },
});
