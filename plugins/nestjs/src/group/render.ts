import { HELPERS, type PluginContext } from '@genara-io/plugin-sdk';
import { closesCycle, type CallGraph } from './calls.js';

type Spec = PluginContext['specData'];
type Service = Spec['services'][string];
type Endpoint = Spec['endpoints'][string];

const PRIMITIVE: Record<string, string> = { STRING: 'string', NUMBER: 'number', DOUBLE: 'number', INTEGER: 'number', BOOLEAN: 'boolean' };

const DECORATOR: Record<string, string> = { GET: 'Get', POST: 'Post', PUT: 'Put', PATCH: 'Patch', DELETE: 'Delete', OPTIONS: 'Options', HEAD: 'Head' };

const INPUTS = [
  { key: 'pathParamDatatypeId', name: 'params', decorator: 'Param' },
  { key: 'queryParamDatatypeId', name: 'query', decorator: 'Query' },
  { key: 'bodyDatatypeId', name: 'body', decorator: 'Body' },
  { key: 'headerDatatypeId', name: 'headers', decorator: 'Headers' },
  { key: 'formDatatypeId', name: 'form', decorator: 'Body' },
] as const;

export const folderOf = (service: Service): string => HELPERS.kebab(service.name);
const classOf = (service: Service, suffix: string): string => `${HELPERS.pascal(service.name)}${suffix}`;

/** One method per endpoint of a service, the shape both the controller and other modules call. */
type Method = {
  endpoint: Endpoint;
  name: string;
  args: { name: string; decorator: string; type: string }[];
  returns: string;
  dtos: string[];
};

function typeOf(spec: Spec, dataTypeId: string, isArray: boolean, dtos: Set<string>): string {
  const type = (spec.dataTypes ?? {})[dataTypeId];
  let base = 'unknown';
  if (type?.isPredefined) base = PRIMITIVE[type.name] ?? 'string';
  else if (type) {
    base = HELPERS.pascal(type.name);
    dtos.add(type.name);
  }
  return isArray ? `${base}[]` : base;
}

// The lowest 2xx response is what the method resolves to; without one, or one without a body, it resolves to nothing.
function successOf(spec: Spec, endpoint: Endpoint) {
  return Object.values(spec.endpointResponseDataTypeAssociations ?? {})
    .filter((response) => response.endpointId === endpoint.id && response.httpStatusCode >= 200 && response.httpStatusCode < 300)
    .sort((left, right) => left.httpStatusCode - right.httpStatusCode)[0];
}

function returnOf(spec: Spec, endpoint: Endpoint, dtos: Set<string>): string {
  const success = successOf(spec, endpoint);
  if (!success?.dataTypeId || success.httpStatusCode === 204) return 'void';
  return typeOf(spec, success.dataTypeId, success.isArray ?? false, dtos);
}

// Nest answers 201 to a POST and 200 to everything else; any other first success status is written out.
export function httpCodeOf(spec: Spec, endpoint: Endpoint): number | null {
  const status = successOf(spec, endpoint)?.httpStatusCode;
  return status === undefined || status === (endpoint.method === 'POST' ? 201 : 200) ? null : status;
}

// A name that starts with a digit, which no method may; a reserved word is a legal method name in a class.
const STARTS_WITH_DIGIT = /^[0-9]/;

const buildMethodName = (name: string): string => {
  const camel = HELPERS.camel(name) || 'handle';
  return STARTS_WITH_DIGIT.test(camel) ? `handle${camel}` : camel;
};

export function methodsOf(spec: Spec, serviceId: string): Method[] {
  const taken = new Map<string, number>();
  return Object.values(spec.endpoints ?? {})
    .filter((endpoint) => endpoint.serviceId === serviceId)
    .sort((left, right) => left.name.localeCompare(right.name) || left.path.localeCompare(right.path) || left.method.localeCompare(right.method))
    .map((endpoint) => {
      const dtos = new Set<string>();
      const base = buildMethodName(endpoint.name);
      const seen = taken.get(base) ?? 0;
      taken.set(base, seen + 1);
      const args = INPUTS.filter((input) => endpoint[input.key]).map((input) => ({
        name: input.name,
        decorator: input.decorator,
        type: typeOf(spec, endpoint[input.key]!, false, dtos),
      }));
      const returns = returnOf(spec, endpoint, dtos);
      return { endpoint, name: seen === 0 ? base : `${base}${seen + 1}`, args, returns, dtos: [...dtos].sort() };
    });
}

const dtoImports = (methods: Method[]): string[] =>
  [...new Set(methods.flatMap((method) => method.dtos))]
    .sort()
    .map((name) => `import { ${HELPERS.pascal(name)} } from '../dto/${HELPERS.kebab(name)}.dto';`);

const calleesOf = (spec: Spec, graph: CallGraph, serviceId: string): Service[] =>
  [...(graph.calls.get(serviceId) ?? [])]
    .map((id) => spec.services[id])
    .filter((service): service is Service => Boolean(service))
    .sort((left, right) => left.name.localeCompare(right.name));

export function serviceTs(spec: Spec, graph: CallGraph, service: Service): string {
  const methods = methodsOf(spec, service.id!);
  const callees = calleesOf(spec, graph, service.id!);
  const common = ['Injectable', ...(callees.length > 0 ? ['Inject', 'forwardRef'] : []), ...(methods.length > 0 ? ['NotImplementedException'] : [])];

  const imports = [
    `import { ${common.join(', ')} } from '@nestjs/common';`,
    ...dtoImports(methods),
    ...callees.map((callee) => `import { ${classOf(callee, 'Service')} } from '../${folderOf(callee)}/${folderOf(callee)}.service';`),
  ];
  // Relation<T> + forwardRef: the ESM emit evaluates a bare constructor type eagerly and hits the TDZ in an import cycle.
  const injections = callees.map((callee) => {
    const type = classOf(callee, 'Service');
    return `    @Inject(forwardRef(() => ${type})) private readonly ${HELPERS.camel(callee.name)}: Relation<${type}>,`;
  });
  const relationAlias = injections.length > 0 ? 'type Relation<T> = T;\n\n' : '';
  const constructor = injections.length > 0 ? [`  constructor(\n${injections.join('\n')}\n  ) {}`] : [];
  const bodies = methods.map((method) => [
    `  async ${method.name}(${method.args.map((arg) => `${arg.name}: ${arg.type}`).join(', ')}): Promise<${method.returns}> {`,
    `    throw new NotImplementedException('${method.endpoint.method} ${method.endpoint.path}');`,
    '  }',
  ].join('\n'));

  return `${imports.join('\n')}

${relationAlias}@Injectable()
export class ${classOf(service, 'Service')} {
${[...constructor, ...bodies].join('\n\n')}
}
`;
}

/** Null when no actor calls any endpoint of this service: then it has no HTTP surface at all. */
export function controllerTs(spec: Spec, graph: CallGraph, service: Service): string | null {
  const methods = methodsOf(spec, service.id!).filter((method) => graph.external.has(method.endpoint.id!));
  if (methods.length === 0) return null;

  const codes = new Map(methods.map((method) => [method.endpoint.id!, httpCodeOf(spec, method.endpoint)]));
  const hasCode = [...codes.values()].some((code) => code !== null);
  const decorators = [...new Set(['Controller', ...(hasCode ? ['HttpCode'] : []), ...methods.flatMap((method) => [DECORATOR[method.endpoint.method]!, ...method.args.map((arg) => arg.decorator)])])].sort();
  const routes = methods.map((method) => [
    `  @${DECORATOR[method.endpoint.method]}('${method.endpoint.path}')`,
    ...(codes.get(method.endpoint.id!) ? [`  @HttpCode(${codes.get(method.endpoint.id!)})`] : []),
    `  ${method.name}(${method.args.map((arg) => `@${arg.decorator}() ${arg.name}: ${arg.type}`).join(', ')}): Promise<${method.returns}> {`,
    `    return this.service.${method.name}(${method.args.map((arg) => arg.name).join(', ')});`,
    '  }',
  ].join('\n'));

  return `import { ${decorators.join(', ')} } from '@nestjs/common';
${dtoImports(methods).map((line) => `${line}\n`).join('')}import { ${classOf(service, 'Service')} } from './${folderOf(service)}.service';

// Same prefix the gateway gives each service, so routes of two services cannot collide.
@Controller('${folderOf(service)}')
export class ${classOf(service, 'Controller')} {
  constructor(private readonly service: ${classOf(service, 'Service')}) {}

${routes.join('\n\n')}
}
`;
}

export function controllerSpecTs(spec: Spec, graph: CallGraph, service: Service): string | null {
  const methods = methodsOf(spec, service.id!).filter((method) => graph.external.has(method.endpoint.id!));
  if (methods.length === 0) return null;
  const cases = methods.map((method) => `  it('${method.name} hands the request to the service', async () => {
    const service = { ${method.name}: jest.fn().mockResolvedValue(undefined) };
    const controller = new ${classOf(service, 'Controller')}(service as never);
    await controller.${method.name}(${method.args.map(() => '{} as never').join(', ')});
    expect(service.${method.name}).toHaveBeenCalledTimes(1);
  });`);
  return `import { ${classOf(service, 'Controller')} } from './${folderOf(service)}.controller';

describe('${classOf(service, 'Controller')}', () => {
${cases.join('\n\n')}
});
`;
}

export const serviceSpecTs = (service: Service): string => `import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { ${classOf(service, 'Service')} } from './${folderOf(service)}.service';

describe('${classOf(service, 'Service')}', () => {
  it('is wired into the app', async () => {
    const app = await Test.createTestingModule({ imports: [AppModule] }).compile();
    expect(app.get(${classOf(service, 'Service')})).toBeInstanceOf(${classOf(service, 'Service')});
  });
});
`;

export function moduleTs(spec: Spec, graph: CallGraph, service: Service, hasController: boolean): string {
  const callees = calleesOf(spec, graph, service.id!);
  const cyclic = callees.some((callee) => closesCycle(graph, service.id!, callee.id!));
  const imports = callees.map((callee) =>
    closesCycle(graph, service.id!, callee.id!) ? `forwardRef(() => ${classOf(callee, 'Module')})` : classOf(callee, 'Module'),
  );
  return `import { Module${cyclic ? ', forwardRef' : ''} } from '@nestjs/common';
${callees.map((callee) => `import { ${classOf(callee, 'Module')} } from '../${folderOf(callee)}/${folderOf(callee)}.module';\n`).join('')}${hasController ? `import { ${classOf(service, 'Controller')} } from './${folderOf(service)}.controller';\n` : ''}import { ${classOf(service, 'Service')} } from './${folderOf(service)}.service';

@Module({
  imports: [${imports.join(', ')}],
  controllers: [${hasController ? classOf(service, 'Controller') : ''}],
  providers: [${classOf(service, 'Service')}],
  exports: [${classOf(service, 'Service')}],
})
export class ${classOf(service, 'Module')} {}
`;
}

export const appModuleTs = (services: Service[]): string => `import { Module } from '@nestjs/common';
${services.map((service) => `import { ${classOf(service, 'Module')} } from './${folderOf(service)}/${folderOf(service)}.module';\n`).join('')}
@Module({
  imports: [${services.map((service) => classOf(service, 'Module')).join(', ')}],
})
export class AppModule {}
`;

// No CORS, no guard, no service token: one person on one machine, offline (decision 2026-11-05).
export const MAIN_TS = `import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import * as dotenv from 'dotenv';
import { AppModule } from './app.module';

async function bootstrap() {
  dotenv.config();
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(process.env.PORT || 3000, process.env.HOST || '127.0.0.1');
}
bootstrap();
`;

// Same distroless line and digest as genara/dockerfile (digest, not a tag: a tag rots silently).
export const packageJson = (name: string, description?: string): string =>
  `${JSON.stringify(
    {
      name,
      version: '1.0.0',
      description: description ?? '',
      private: true,
      license: 'UNLICENSED',
      scripts: { build: 'nest build', start: 'nest start', 'start:dev': 'nest start --watch', 'start:prod': 'node dist/src/main', test: 'bun test src' },
      dependencies: {
        '@nestjs/common': '^12.0.1',
        '@nestjs/core': '^12.0.1',
        '@nestjs/platform-express': '^12.0.1',
        'class-transformer': '^0.5.1',
        'class-validator': '^0.15.1',
        dotenv: '^17.2.2',
        'reflect-metadata': '^0.2.2',
        rxjs: '^7.8.1',
      },
      devDependencies: {
        '@nestjs/cli': '^12.0.0',
        '@nestjs/schematics': '^12.0.1',
        '@nestjs/testing': '^12.0.1',
        '@types/bun': '^1.4.2',
        '@types/express': '^5.0.0',
        '@types/node': '^22.10.7',
        typescript: '^6.0.3',
      },
    },
    null,
    2,
  )}\n`;

export const TSCONFIG_JSON = `{
  "compilerOptions": {
    "module": "commonjs",
    "declaration": false,
    "removeComments": true,
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "allowSyntheticDefaultImports": true,
    "esModuleInterop": true,
    "target": "ES2024",
    "sourceMap": true,
    "outDir": "./dist",
    "rootDir": "./",
    "incremental": true,
    "skipLibCheck": true,
    "strictNullChecks": true,
    "strictPropertyInitialization": false,
    "types": ["node", "bun", "bun-types/test-globals"]
  }
}
`;

export const TSCONFIG_BUILD_JSON = `{
  "extends": "./tsconfig.json",
  "exclude": ["node_modules", "dist", "**/*spec.ts", "**/*.test.ts"]
}
`;

export const NEST_CLI_JSON = `{
  "$schema": "https://json.schemastore.org/nest-cli",
  "collection": "@nestjs/schematics",
  "sourceRoot": "src",
  "compilerOptions": { "deleteOutDir": true }
}
`;
