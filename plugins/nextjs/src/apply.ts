import { buildAppUnits, definePlugin, HELPERS, type PluginContext } from '@genara-io/plugin-sdk';
import {
  buildAppTs,
  DATA_TS,
  DATA_VIEW_TSX,
  buildCliMainTs,
  buildFolder,
  buildHomeFallbackTsx,
  buildLayoutTsx,
  buildMethods,
  buildPageTsx,
  buildRoutePath,
  buildRouteTs,
  NEXT_CONFIG,
  type Method,
} from './render.js';

type Spec = PluginContext['specData'];

// Endpoints an actor calls in a workflow: the same rule nestjs-monolith uses for its controllers.
function collectActorEndpoints(spec: Spec): Set<string> {
  const reached = new Set<string>();
  for (const workflow of Object.values(spec.workflows ?? {})) {
    const elements = workflow.elements ?? {};
    for (const connector of Object.values(workflow.connectors ?? {})) {
      const origin = elements[connector.originId];
      const target = elements[connector.destinationId];
      if (origin?.type === 'actor' && target?.type === 'endpoint') reached.add(target.endpointId);
    }
  }
  return reached;
}

// Static assets of a UI are files, not pages: the route handler of the service serves them.
const ASSET_PATH = /^\/assets(\/|$)/;

// The Next patch: scripts, dependencies and the compiler options Next needs next to the Nest ones.
const PACKAGE_PATCH = {
  dependencies: { '@libsql/client': '^0.17.0', next: '^16.4.6', react: '^19.3.1', 'react-dom': '^19.3.1' },
  devDependencies: { '@types/react': '^19.2.0', '@types/react-dom': '^19.2.0' },
};

const TSCONFIG_PATCH = {
  compilerOptions: {
    jsx: 'preserve',
    lib: ['dom', 'dom.iterable', 'esnext'],
    module: 'esnext',
    moduleResolution: 'bundler',
    isolatedModules: true,
    noEmit: true,
    plugins: [{ name: 'next' }],
  },
  include: ['next-env.d.ts', 'src', '.next/types/**/*.ts', '.next/dev/types/**/*.ts'],
  exclude: ['node_modules', 'dist'],
};

// Build output, generated types and the local data folder stay out of git.
// Anchored: a bare data/ would also hide source folders named data, such as src/mock/data.
const IGNORED = ['.next/', 'next-env.d.ts', '/data/'];

export default definePlugin({
  async apply(ctx) {
    const spec = ctx.specData;
    const services = Object.values(spec.services ?? {}).filter((service) => Boolean(service.id));
    const uiName = String(ctx.config.options.uiService ?? 'ui-service');
    const cliName = String(ctx.config.options.cliService ?? 'cli-service');
    const ui = services.find((service) => service.name === uiName);
    const cli = services.find((service) => service.name === cliName);
    const actorEndpoints = collectActorEndpoints(spec);
    const slug = HELPERS.kebab(spec.slug);
    const title = spec.name || slug;
    // The Next app joins the NestJS app that holds the UI service; without one, the first group.
    const units = buildAppUnits(ctx);
    const app = units.find((unit) => ui !== undefined && unit.serviceIds.includes(ui.id!)) ?? units.find((unit) => unit.grouped);
    if (!app) {
      ctx.log('warn', `no app of io.genara.nestjs holds ${uiName} and there is no group: nothing to join, no Next app written`);
      return;
    }
    const at = (path: string): string => `${app.dir}/${path}`;

    const buildScripts = {
      dev: 'next dev -H 127.0.0.1',
      serve: 'next dev -H 127.0.0.1',
      'serve:prod': 'node dist/app/server.js',
      build: `next build && bun build --compile src/cli/main.ts --external @nestjs/websockets --external '@nestjs/websockets/*' --external @nestjs/microservices --external '@nestjs/microservices/*' --external @nestjs/platform-express --outfile dist/${slug} && rm -rf dist/app && cp -R .next/standalone dist/app && mkdir -p dist/app/.next && cp -R .next/static dist/app/.next/static && cp -R ../../databases dist/app/databases`,
    };
    await ctx.workspace.mergeJson(at('package.json'), { ...PACKAGE_PATCH, scripts: buildScripts });
    await ctx.workspace.mergeJson(at('tsconfig.json'), TSCONFIG_PATCH);
    await ctx.workspace.write(at('next.config.mjs'), NEXT_CONFIG);
    const ignored = (await ctx.workspace.read(at('.gitignore'))) ?? '';
    const missing = IGNORED.filter((line) => !ignored.split('\n').includes(line));
    // Trailing newlines of an existing file collapse to exactly one before the Next block is appended.
    const head = ignored === '' ? '' : `${ignored.replace(/\n*$/, '\n')}\n`;
    if (missing.length > 0) await ctx.workspace.write(at('.gitignore'), `${head}# next\n${missing.join('\n')}\n`);
    await ctx.workspace.write(at('src/server/app.ts'), buildAppTs(
        Object.values(spec.databases ?? {}).map((database) => database.name).sort(),
        [...services].sort((left, right) => left.name.localeCompare(right.name)),
      ));
    await ctx.workspace.write(at('src/server/data.ts'), DATA_TS);
    await ctx.workspace.write(at('src/app/layout.tsx'), buildLayoutTsx(title));
    await ctx.workspace.write(at('src/app/data-view.tsx'), DATA_VIEW_TSX);

    const pages = ui
      ? buildMethods(spec, ui.id!).filter((method) => method.endpoint.method === 'GET' && !ASSET_PATH.test(method.endpoint.path))
      : [];
    const hasHome = pages.some((method) => buildRoutePath(method.endpoint.path) === '');
    if (!hasHome) await ctx.workspace.write(at('src/app/page.tsx'), buildHomeFallbackTsx(title));
    for (const method of pages) {
      const routePath = buildRoutePath(method.endpoint.path);
      await ctx.workspace.write(at(`src/app/${routePath === '' ? '' : `${routePath}/`}page.tsx`), buildPageTsx(ui!, method));
    }

    let routeCount = 0;
    for (const service of services.sort((left, right) => left.name.localeCompare(right.name))) {
      const isPage = (method: Method): boolean => service.id === ui?.id && pages.includes(method);
      const routed = buildMethods(spec, service.id!).filter((method) => actorEndpoints.has(method.endpoint.id!) && !isPage(method));
      const byPath = new Map<string, Method[]>();
      for (const method of routed) byPath.set(method.endpoint.path, [...(byPath.get(method.endpoint.path) ?? []), method]);
      for (const [path, methods] of [...byPath].sort(([left], [right]) => left.localeCompare(right))) {
        const routePath = buildRoutePath(path);
        await ctx.workspace.write(at(`src/app/api/${buildFolder(service)}/${routePath === '' ? '' : `${routePath}/`}route.ts`), buildRouteTs(service, methods));
        routeCount += 1;
      }
    }

    const commands = cli ? buildMethods(spec, cli.id!) : [];
    await ctx.workspace.write(at('src/cli/main.ts'), buildCliMainTs(cli, commands, slug));
    ctx.log('info', `${pages.length} page(s), ${routeCount} route(s), ${commands.length} command(s)`);
  },
});
