import { applyDecorators, type AppUnit, type EndpointSource, HELPERS, inUnit, type PluginContext, readElements, type ResolvedEndpoint, type ResolvedResponse, resolveServiceEndpoints } from '@genara-io/plugin-sdk';
import { kebabCase, pascalCase } from '@genara-io/genarajs';
import { addImport } from './add-import.js';

type Scope = Record<string, string | boolean>;

// A route decorator such as @Get("/invoices/:id") or an aliased @Get2(): the verb and an optional quoted path.
const ROUTE = /@(Get|Post|Put|Patch|Delete|Options|Head)\d*\(\s*(?:'([^']*)'|"([^"]*)")?\s*\)/;
// A controller decorator, aliased or not, with no argument or one quoted prefix, e.g. @Controller() or @Controller2('orders').
const CONTROLLER = /@Controller\d*\(\s*(?:'([^']*)'|"([^"]*)")?\s*\)/;

// The decorator that opens a route of an app with an access check, aliased or not: @Public() or @Public2().
const PUBLIC = /@Public\d*\(\)/;

// The spec's predefined types as the constructor @ApiResponse names.
const SCALARS: Record<string, string> = { STRING: 'String', NUMBER: 'Number', INTEGER: 'Number', BOOLEAN: 'Boolean', DATE: 'Date' };

/** `GET /invoices/:` for prefix and path joined; a parameter name does not change which requests a route serves. */
export function normalizeRoute(method: string, ...paths: string[]): string {
  const segments = paths
    .flatMap((path) => path.split('/'))
    .filter((segment) => segment !== '')
    .map((segment) => (segment.startsWith(':') ? ':' : segment));
  return `${method.toUpperCase()} /${segments.join('/')}`;
}

/** Member ids per route, in source order, so two endpoints on one route pair up in spec order. */
export function indexRoutes(source: string): Map<string, string[]> {
  const byRoute = new Map<string, string[]>();
  for (const element of readElements(source)) {
    if (element.kind !== 'class') continue;
    const controller = CONTROLLER.exec(element.text);
    if (!controller) continue;
    const prefix = controller[1] ?? controller[2] ?? '';
    for (const member of element.members) {
      const match = ROUTE.exec(member.text);
      if (!match) continue;
      const route = normalizeRoute(match[1]!, prefix, match[2] ?? match[3] ?? '/');
      byRoute.set(route, [...(byRoute.get(route) ?? []), member.id]);
    }
  }
  return byRoute;
}

/** The members a caller without a token may reach. */
const collectPublicMembers = (source: string): Set<string> =>
  new Set(readElements(source).flatMap((element) => (element.kind === 'class' ? element.members : [])).filter((member) => PUBLIC.test(member.text)).map((member) => member.id));

const buildPath = (ep: ResolvedEndpoint): string => ep.path.map((segment) => ('text' in segment ? segment.text : `:${segment.param}`)).join('/');

/** `../dto` from src/orders/orders.controller.ts, `./dto` from src/x.controller.ts. */
export function buildDtoImportPath(controllerPath: string, unit: AppUnit): string {
  const depth = controllerPath.slice(inUnit(unit, 'src/').length).split('/').length - 1;
  return depth === 0 ? './dto' : `${'../'.repeat(depth)}dto`;
}

/** `@ApiOperation` with the spec name, one `@ApiResponse` per status and, where a checked app asks for a token, `@ApiBearerAuth` on every route. */
export async function decorateControllers(ctx: PluginContext, unit: AppUnit, isChecked = false): Promise<void> {
  // The routes of a workload start with the name of their service.
  const endpoints = unit.serviceIds.flatMap((serviceId) => {
    const prefix = unit.grouped ? HELPERS.kebab(ctx.specData.services[serviceId]?.name ?? '') : '';
    return resolveServiceEndpoints(ctx.specData as EndpointSource, serviceId).map((ep) => ({ ep, prefix }));
  });
  if (endpoints.length === 0) return;

  const classes = new Map<string, boolean>();
  // Read off the DTO file genara/nestjs wrote: only a class exists at runtime, a schema or a type alias cannot be named.
  const hasRuntimeClass = async (name: string): Promise<boolean> => {
    const path = inUnit(unit, `src/dto/${kebabCase(name)().toString()}.dto.ts`);
    if (!classes.has(path)) {
      const source = (await ctx.workspace.read(path)) ?? '';
      classes.set(path, readElements(source).some((element) => element.kind === 'class' && element.name === pascalCase(name)().toString()));
    }
    return classes.get(path)!;
  };

  const paths = (await ctx.workspace.list(inUnit(unit, 'src'))).filter((path) => path.endsWith('.controller.ts')).sort();
  for (const path of paths) {
    const source = await ctx.workspace.read(path);
    if (source === null) continue;
    const byRoute = indexRoutes(source);
    const open = collectPublicMembers(source);
    let hasTokenRoute = false;
    const scopes: Record<string, Scope> = {};
    const statuses = new Set<number>();
    const dtos = new Set<string>();
    for (const { ep, prefix } of endpoints) {
      const memberId = byRoute.get(normalizeRoute(ep.method, prefix, buildPath(ep)))?.shift();
      if (memberId === undefined) continue;
      const scope: Scope = { routed: true, operation: `{ operationId: ${JSON.stringify(ep.name)} }` };
      if (isChecked && !open.has(memberId)) {
        scope.asksForToken = true;
        hasTokenRoute = true;
      }
      const responses: ResolvedResponse[] = [...(ep.success === undefined ? [] : [ep.success]), ...ep.others];
      for (const { status, dataType, isArray } of responses) {
        const scalar = dataType.isPredefined ? SCALARS[dataType.name.toUpperCase()] : undefined;
        if (scalar === undefined && !(await hasRuntimeClass(dataType.name))) continue;
        const name = scalar ?? pascalCase(dataType.name)().toString();
        if (scalar === undefined) dtos.add(dataType.name);
        scope[`has${status}`] = true;
        scope[`response${status}`] = `{ status: ${status}, type: ${isArray ? `[${name}]` : name} }`;
        statuses.add(status);
      }
      scopes[memberId] = scope;
    }
    if (Object.keys(scopes).length === 0) continue;

    // Each insert lands above the route decorator and before the previous one, so the list runs bottom to top.
    const decorated = applyDecorators({ path, source, memberScopes: scopes }, [
      ...[...statuses].sort((left, right) => right - left).map((status) => ({
        target: 'endpoint' as const,
        when: { [`has${status}`]: true },
        decorator: `@ApiResponse({response${status}})`,
      })),
      { target: 'endpoint' as const, when: { asksForToken: true }, decorator: '@ApiBearerAuth()' },
      { target: 'endpoint' as const, when: { routed: true }, decorator: '@ApiOperation({operation})' },
    ]);
    if (decorated.applied.length === 0) continue;

    // No `imports` on the contributions: mergeImports would re-sort every import of a file genara/nestjs owns.
    const names = [...(hasTokenRoute ? ['ApiBearerAuth'] : []), 'ApiOperation', ...(statuses.size > 0 ? ['ApiResponse'] : [])].join(', ');
    let woven = addImport(decorated.source, `import { ${names} } from '@nestjs/swagger';`);
    const dtoPath = buildDtoImportPath(path, unit);
    for (const name of [...dtos].sort()) {
      woven = addImport(woven, `import { ${pascalCase(name)().toString()} } from '${dtoPath}/${kebabCase(name)().toString()}.dto';`);
    }
    await ctx.workspace.write(path, woven);
  }
}
