import { inUnit, type PluginContext } from '@genara-io/plugin-sdk';
import { type App, DOCUMENT_PATH, type Edit, editFile, PAGE_PATH, replaceTexts } from './edit.js';

// springdoc 3 is for Spring Boot 4 (springdoc.org, read 2026-12-27); 3.3.1 is built on Boot 4.2.0, the version genara/spring-boot writes.
const SPRINGDOC_VERSION = '3.3.1';

const POM_EDITS: Edit[] = [
  ['    <java.version>25</java.version>\n', `    <java.version>25</java.version>\n    <springdoc.version>${SPRINGDOC_VERSION}</springdoc.version>\n`],
  [
    '    <dependency>\n      <groupId>org.springframework.boot</groupId>\n      <artifactId>spring-boot-starter-test</artifactId>\n',
    `    <dependency>
      <groupId>org.springdoc</groupId>
      <artifactId>springdoc-openapi-starter-webmvc-ui</artifactId>
      <version>\${springdoc.version}</version>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-test</artifactId>
`,
  ],
];

// Without the flat setting a query record is one parameter that holds an object, and the page asks for JSON there.
const SPRINGDOC_YAML = `springdoc:
  default-flat-param-object: true
  api-docs:
    path: ${DOCUMENT_PATH}
  swagger-ui:
    path: ${PAGE_PATH}
`;

const ERROR_RULE = '            .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()\n';
const DOCUMENT_RULES = `${ERROR_RULE}            // The page of the API document names no route; the document, as JSON and as YAML, asks for a token.
            .requestMatchers(HttpMethod.GET, "${PAGE_PATH}", "/swagger-ui/**", "${DOCUMENT_PATH}/swagger-config").permitAll()
            .requestMatchers(HttpMethod.GET, "${DOCUMENT_PATH}", "${DOCUMENT_PATH}.yaml").authenticated()
`;

export const isSpringBootApp = async (ctx: PluginContext, { unit }: App): Promise<boolean> =>
  ((await ctx.workspace.read(inUnit(unit, 'pom.xml'))) ?? '').includes('<artifactId>spring-boot-starter-parent</artifactId>');

const formatJavaString = (text: string): string =>
  `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\r', '\\r').replaceAll('\n', '\\n')}"`;

// springdoc goes by the field of a query record; its name in the request stands in @BindParam, which a field cannot carry.
const NAMES_BEAN = `

  /** The name a parameter has in the request: springdoc does not read {@code @BindParam}, and {@code @JsonProperty} says the same. */
  @Bean
  ParameterCustomizer parameterNames() {
    return (parameter, source) -> {
      JsonProperty property = source.getParameterAnnotation(JsonProperty.class);
      if (property != null) parameter.setName(parameter.getName().substring(0, parameter.getName().lastIndexOf('.') + 1) + property.value());
      return parameter;
    };
  }
`;

function renderConfiguration(packageName: string, { title, description }: App, isChecked: boolean, hasBoundNames: boolean): string {
  const info = `@Info(title = ${formatJavaString(title)}, description = ${formatJavaString(description)}, version = "1.0")`;
  const imports = [
    ...(hasBoundNames ? ['com.fasterxml.jackson.annotation.JsonProperty'] : []),
    'io.swagger.v3.oas.annotations.OpenAPIDefinition',
    ...(isChecked ? ['io.swagger.v3.oas.annotations.enums.SecuritySchemeType'] : []),
    'io.swagger.v3.oas.annotations.info.Info',
    ...(isChecked ? ['io.swagger.v3.oas.annotations.security.SecurityRequirement', 'io.swagger.v3.oas.annotations.security.SecurityScheme'] : []),
    ...(hasBoundNames ? ['org.springdoc.core.customizers.ParameterCustomizer', 'org.springframework.context.annotation.Bean'] : []),
    'org.springframework.context.annotation.Configuration',
  ];
  const comment = isChecked
    ? '/** What the API document says beside the controllers. Every route asks for a token but those with {@code @SecurityRequirements}. */'
    : '/** What the API document says beside the controllers. */';
  const annotations = isChecked
    ? `@OpenAPIDefinition(\n    info = ${info},\n    security = @SecurityRequirement(name = "bearer"))\n@SecurityScheme(name = "bearer", type = SecuritySchemeType.HTTP, scheme = "bearer", bearerFormat = "JWT")`
    : `@OpenAPIDefinition(info = ${info})`;
  return `package ${packageName}.web;

${imports.map((name) => `import ${name};\n`).join('')}
${comment}
@Configuration
${annotations}
public class OpenApiConfiguration {${hasBoundNames ? NAMES_BEAN : ''}}
`;
}

// A rule of SecurityConfiguration.java that lets anyone in: takes the method and the quoted path of `.requestMatchers(HttpMethod.GET, "/x").permitAll()`.
const PUBLIC_RULE = /\.requestMatchers\(HttpMethod\.([A-Z]+), ("(?:[^"\\]|\\.)*")\)\.permitAll\(\)/g;

const MAPPINGS: Record<string, string> = { GET: 'GetMapping', POST: 'PostMapping', PUT: 'PutMapping', PATCH: 'PatchMapping', DELETE: 'DeleteMapping' };

/** The line above a handler as genara/spring-boot writes it for a route. */
function buildMappingLine(method: string, path: string): string {
  const mapping = MAPPINGS[method];
  const isRoot = path === '"/"';
  if (mapping === undefined) return `  @RequestMapping(method = RequestMethod.${method}${isRoot ? '' : `, path = ${path}`})\n`;
  return `  @${mapping}${isRoot ? '' : `(${path})`}\n`;
}

const MARK_IMPORT = 'import io.swagger.v3.oas.annotations.security.SecurityRequirements;';

/** The import at its place in the sorted ones of a file. */
function addSortedImport(source: string): string {
  const lines = source.split('\n');
  const at = lines.findIndex((line) => line.startsWith('import ') && line > MARK_IMPORT);
  return [...lines.slice(0, at), MARK_IMPORT, ...lines.slice(at)].join('\n');
}

/** Marks the handlers a caller without a token reaches, so the document asks for none there. */
async function markPublicHandlers(ctx: PluginContext, controllers: string[], security: string): Promise<void> {
  const open = new Set([...security.matchAll(PUBLIC_RULE)].map(([, method, path]) => buildMappingLine(method!, path!)));
  for (const path of controllers) {
    const source = (await ctx.workspace.read(path))!;
    const found = [...open].filter((line) => source.includes(line));
    if (found.length === 0) continue;
    for (const line of found) open.delete(line);
    await ctx.workspace.write(path, addSortedImport(replaceTexts(path, source, found.map((line) => [line, `${line}  @SecurityRequirements\n`]))));
  }
  if (open.size > 0) throw new Error(`no controller has the handler of ${[...open].map((line) => line.trim()).join(', ')}`);
}

export async function writeSpringBoot(ctx: PluginContext, app: App): Promise<void> {
  const { unit } = app;
  const sources = (await ctx.workspace.list(inUnit(unit, 'src/main/java'))).sort();
  const main = sources.find((path) => path.endsWith('Application.java'));
  if (main === undefined) throw new Error(`${unit.dir} has no application class`);
  const folder = main.slice(0, main.lastIndexOf('/'));
  const packageName = folder.slice(inUnit(unit, 'src/main/java/').length).replaceAll('/', '.');

  await editFile(ctx, inUnit(unit, 'pom.xml'), POM_EDITS);
  const yaml = inUnit(unit, 'src/main/resources/application.yml');
  await ctx.workspace.write(yaml, `${(await ctx.workspace.read(yaml))!.trimEnd()}\n${SPRINGDOC_YAML}`);

  // genara/spring-boot writes this file into an app that asks its callers for a token.
  const securityPath = `${folder}/security/SecurityConfiguration.java`;
  const security = await ctx.workspace.read(securityPath);
  const models = await Promise.all(sources.filter((path) => path.startsWith(`${folder}/model/`)).map((path) => ctx.workspace.read(path)));
  const hasBoundNames = models.some((source) => source?.includes('@BindParam('));
  await ctx.workspace.write(`${folder}/web/OpenApiConfiguration.java`, renderConfiguration(packageName, app, security !== null, hasBoundNames));
  if (security === null) return;
  await markPublicHandlers(ctx, sources.filter((path) => path.startsWith(`${folder}/web/`) && path.endsWith('Controller.java')), security);
  await ctx.workspace.write(securityPath, replaceTexts(securityPath, security, [[ERROR_RULE, DOCUMENT_RULES]]));
}
