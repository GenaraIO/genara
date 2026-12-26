import { buildPathSegments } from '@genara-io/plugin-sdk';
import {
  buildKebabName,
  buildMemberName,
  buildPackageSegment,
  buildTypeName,
  formatCommentText,
  formatStringLiteral,
} from './java';

export type SpecField = {
  name: string;
  parentDataTypeId: string;
  dataTypeId: string;
  isRequired: boolean;
  isArray?: boolean;
  description?: string;
  constraints?: { format?: string; pattern?: string; minLength?: number; maxLength?: number; minimum?: number; maximum?: number };
};

export type SpecEndpoint = {
  name: string;
  method: string;
  path: string;
  serviceId: string;
  description?: string;
  bodyDatatypeId?: string;
  queryParamDatatypeId?: string;
  pathParamDatatypeId?: string;
  headerDatatypeId?: string;
  formDatatypeId?: string;
};

export type Spec = {
  services: Record<string, { name: string; description?: string }>;
  dataTypes: Record<string, { name: string; isPredefined?: boolean; description?: string }>;
  fields: Record<string, SpecField>;
  endpoints: Record<string, SpecEndpoint>;
  endpointResponseDataTypeAssociations: Record<string, { endpointId: string; dataTypeId?: string; httpStatusCode?: number; isArray?: boolean }>;
  variables: Record<string, { name: string; description?: string; value?: string; kind?: string }>;
  variableServiceAssociations: Record<string, { serviceId: string; variableId: string; overrideValue?: string }>;
};

/** The Java package of one service: `app.<service>`. */
export const buildPackageName = (serviceName: string): string => `app.${buildPackageSegment(serviceName)}`;

/** The folder every other service plugin writes to (Dockerfile, compose, CI): the spec name as it is. */
export const buildServiceFolder = (serviceName: string): string => `services/${serviceName}`;

const PREDEFINED_JAVA: Record<string, { type: string; imports: string[] }> = {
  STRING: { type: 'String', imports: [] },
  INTEGER: { type: 'Integer', imports: [] },
  BIGINT: { type: 'Long', imports: [] },
  NUMBER: { type: 'BigDecimal', imports: ['java.math.BigDecimal'] },
  DOUBLE: { type: 'Double', imports: [] },
  BOOLEAN: { type: 'Boolean', imports: [] },
  DATE: { type: 'LocalDate', imports: ['java.time.LocalDate'] },
  UNKNOWN: { type: 'Object', imports: [] },
};

const javaDoc = (indent: string, text: string | undefined): string => (text ? `${indent}/** ${formatCommentText(text)} */\n` : '');

// Java types Bean Validation checks as text or as a number; a constraint on any other type fails every request at runtime.
const TEXT_TYPES = new Set(['String']);
const NUMBER_TYPES = new Set(['Integer', 'Long', 'BigDecimal', 'Double']);

/** The annotations a constraint gives on one value; only those Hibernate Validator supports for its Java type. */
function buildValueAnnotations(type: string, constraints: NonNullable<SpecField['constraints']>, imports: string[]): string[] {
  const annotations: string[] = [];
  const add = (annotation: string, name: string) => {
    annotations.push(annotation);
    imports.push(`jakarta.validation.constraints.${name}`);
  };
  if (TEXT_TYPES.has(type)) {
    if (constraints.format === 'email') add('@Email', 'Email');
    if (constraints.pattern !== undefined) add(`@Pattern(regexp = ${formatStringLiteral(constraints.pattern)})`, 'Pattern');
    const size = [
      Number.isInteger(constraints.minLength) ? `min = ${constraints.minLength}` : '',
      Number.isInteger(constraints.maxLength) ? `max = ${constraints.maxLength}` : '',
    ].filter(Boolean);
    if (size.length > 0) add(`@Size(${size.join(', ')})`, 'Size');
  }
  if (NUMBER_TYPES.has(type)) {
    // Only finite numbers reach the annotation text; anything else is not written.
    for (const [key, name] of [['minimum', 'DecimalMin'], ['maximum', 'DecimalMax']] as const) {
      const bound = constraints[key];
      if (typeof bound === 'number' && Number.isFinite(bound)) add(`@${name}("${bound}")`, name);
    }
  }
  return annotations;
}

/**
 * The Java type of a field, with its imports and the annotations on the component itself. A list carries the value's
 * constraints on its element (`List<@Email String>`), and a nested record cascades with @Valid, else nobody checks it.
 */
function buildFieldType(spec: Spec, field: SpecField): { type: string; imports: string[]; annotations: string[] } {
  const target = spec.dataTypes[field.dataTypeId];
  const isPredefined = target === undefined || target.isPredefined === true;
  const base = isPredefined ? (PREDEFINED_JAVA[target?.name ?? 'UNKNOWN'] ?? PREDEFINED_JAVA.UNKNOWN!) : { type: buildTypeName(target.name), imports: [] };
  const imports = [...base.imports];
  const constraints = field.constraints ?? {};
  let valueType = base.type;
  if (valueType === 'String' && constraints.format === 'uuid') {
    valueType = 'UUID';
    imports.push('java.util.UUID');
  }

  const valueAnnotations = buildValueAnnotations(valueType, constraints, imports);
  if (!isPredefined) {
    valueAnnotations.unshift('@Valid');
    imports.push('jakarta.validation.Valid');
  }
  const required = field.isRequired ? ['@NotNull'] : [];
  if (field.isRequired) imports.push('jakarta.validation.constraints.NotNull');
  if (field.isArray !== true) return { type: valueType, imports, annotations: [...required, ...valueAnnotations] };

  imports.push('java.util.List');
  return { type: `List<${[...valueAnnotations, valueType].join(' ')}>`, imports, annotations: required };
}

/** `public record Invoice(@NotNull String id, …) {}` with each component's wire name kept by @JsonProperty. */
export function renderRecord(spec: Spec, dataTypeId: string, packageName: string): string {
  const dataType = spec.dataTypes[dataTypeId]!;
  const imports = new Set<string>();
  const taken = new Set<string>();
  const components = Object.values(spec.fields)
    .filter((field) => field.parentDataTypeId === dataTypeId)
    .map((field) => {
      const { type, imports: needed, annotations } = buildFieldType(spec, field);
      for (const entry of needed) imports.add(entry);
      let name = buildMemberName(field.name);
      while (taken.has(name)) name = `${name}_`;
      taken.add(name);
      if (name !== field.name) {
        annotations.unshift(`@JsonProperty(${formatStringLiteral(field.name)})`);
        imports.add('com.fasterxml.jackson.annotation.JsonProperty');
      }
      return `${javaDoc('    ', field.description)}    ${[...annotations, type, name].join(' ')}`;
    });
  const importLines = [...imports].sort().map((entry) => `import ${entry};`);
  return [
    `package ${packageName}.model;`,
    '',
    ...(importLines.length > 0 ? [...importLines, ''] : []),
    `${javaDoc('', dataType.description)}public record ${buildTypeName(dataType.name)}(`,
    `${components.join(',\n')}) {}`,
    '',
  ].join('\n');
}

/** Every declared type an endpoint of the service names, and every type those reach through their fields. */
export function collectServiceTypes(spec: Spec, serviceId: string): string[] {
  const pending: string[] = [];
  for (const [endpointId, endpoint] of Object.entries(spec.endpoints)) {
    if (endpoint.serviceId !== serviceId) continue;
    pending.push(
      ...[endpoint.bodyDatatypeId, endpoint.queryParamDatatypeId, endpoint.pathParamDatatypeId, endpoint.headerDatatypeId, endpoint.formDatatypeId].filter(
        (id): id is string => id !== undefined,
      ),
    );
    for (const response of Object.values(spec.endpointResponseDataTypeAssociations)) if (response.endpointId === endpointId && response.dataTypeId !== undefined) pending.push(response.dataTypeId);
  }
  const found = new Set<string>();
  while (pending.length > 0) {
    const id = pending.pop()!;
    const dataType = spec.dataTypes[id];
    if (found.has(id) || dataType === undefined || dataType.isPredefined === true) continue;
    found.add(id);
    for (const field of Object.values(spec.fields)) if (field.parentDataTypeId === id) pending.push(field.dataTypeId);
  }
  return [...found].sort((left, right) => spec.dataTypes[left]!.name.localeCompare(spec.dataTypes[right]!.name));
}

// The HttpStatus constant per success code; a code not listed keeps Spring's 200.
const STATUS_CONSTANT: Record<number, string> = {
  200: 'OK',
  201: 'CREATED',
  202: 'ACCEPTED',
  203: 'NON_AUTHORITATIVE_INFORMATION',
  204: 'NO_CONTENT',
  205: 'RESET_CONTENT',
  206: 'PARTIAL_CONTENT',
};

const MAPPING: Record<string, string> = {
  GET: 'GetMapping',
  POST: 'PostMapping',
  PUT: 'PutMapping',
  PATCH: 'PatchMapping',
  DELETE: 'DeleteMapping',
};


const buildTypeReference = (spec: Spec, dataTypeId: string): string => {
  const dataType = spec.dataTypes[dataTypeId];
  if (dataType === undefined) return 'Object';
  return dataType.isPredefined === true ? (PREDEFINED_JAVA[dataType.name] ?? PREDEFINED_JAVA.UNKNOWN!).type : buildTypeName(dataType.name);
};

/** One handler: mapping, status, parameters for path, query, header, body and form, and an empty body. */
function renderHandler(spec: Spec, endpointId: string, endpoint: SpecEndpoint, methodName: string): string {
  const responses = Object.values(spec.endpointResponseDataTypeAssociations)
    .filter((entry) => entry.endpointId === endpointId)
    .sort((left, right) => (left.httpStatusCode ?? 200) - (right.httpStatusCode ?? 200));
  const success = responses.find((entry) => (entry.httpStatusCode ?? 200) < 300);
  const status = success?.httpStatusCode ?? 200;
  const returned = success?.dataTypeId === undefined ? 'void' : success.isArray === true ? `List<${buildTypeReference(spec, success.dataTypeId)}>` : buildTypeReference(spec, success.dataTypeId);

  // The SDK's reading of a path, the same one every guard matches routes with: a segment starting with ":" is a parameter.
  const segments = buildPathSegments(endpoint.path);
  const path = segments.map((segment) => ('param' in segment ? `{${segment.param}}` : segment.text)).join('/');
  const parameters: string[] = [];
  // A path parameter may be called "body" or "query" too; javac allows each name once per method.
  const taken = new Set<string>();
  const claim = (name: string): string => {
    let unique = name;
    while (taken.has(unique)) unique = `${unique}_`;
    taken.add(unique);
    return unique;
  };
  for (const segment of segments) {
    if ('param' in segment) parameters.push(`@PathVariable(${formatStringLiteral(segment.param)}) String ${claim(buildMemberName(segment.param, 'path'))}`);
  }
  if (endpoint.queryParamDatatypeId) parameters.push(`@Valid @ModelAttribute ${buildTypeReference(spec, endpoint.queryParamDatatypeId)} ${claim('query')}`);
  if (endpoint.headerDatatypeId) parameters.push(`@RequestHeader Map<String, String> ${claim('headers')}`);
  if (endpoint.formDatatypeId) parameters.push(`@Valid @ModelAttribute ${buildTypeReference(spec, endpoint.formDatatypeId)} ${claim('form')}`);
  if (endpoint.bodyDatatypeId) parameters.push(`@Valid @RequestBody ${buildTypeReference(spec, endpoint.bodyDatatypeId)} ${claim('body')}`);

  const mapping = MAPPING[endpoint.method] ?? 'RequestMapping';
  const target = path === '' ? '' : `(${formatStringLiteral(`/${path}`)})`;
  const methodArgument = mapping === 'RequestMapping' ? `(method = RequestMethod.${endpoint.method}${path === '' ? '' : `, path = ${formatStringLiteral(`/${path}`)}`})` : target;
  return [
    javaDoc('  ', endpoint.description).trimEnd(),
    `  @${mapping}${methodArgument}`,
    status === 200 || STATUS_CONSTANT[status] === undefined ? '' : `  @ResponseStatus(HttpStatus.${STATUS_CONSTANT[status]})`,
    `  @Operation(operationId = ${formatStringLiteral(endpoint.name)})`,
    `  public ${returned} ${methodName}(${parameters.join(', ')}) {`,
    '  }',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

// The classes a handler may name; only those that one does are imported.
const HANDLER_IMPORTS = [
  'jakarta.validation.Valid',
  'java.math.BigDecimal',
  'java.time.LocalDate',
  'java.util.List',
  'java.util.Map',
  'org.springframework.http.HttpStatus',
];

/** One controller per service, every handler with an empty body. */
export function renderController(spec: Spec, serviceId: string, packageName: string, className: string, hasModels: boolean): string {
  const taken = new Set<string>();
  const handlers = Object.entries(spec.endpoints)
    .filter(([, endpoint]) => endpoint.serviceId === serviceId)
    .sort(([, left], [, right]) => left.name.localeCompare(right.name) || left.method.localeCompare(right.method))
    .map(([endpointId, endpoint]) => {
      let methodName = buildMemberName(endpoint.name, 'handle');
      while (taken.has(methodName)) methodName = `${methodName}${buildTypeName(endpoint.method.toLowerCase())}`;
      taken.add(methodName);
      return renderHandler(spec, endpointId, endpoint, methodName);
    });
  const body = handlers.join('\n\n');
  // The class name as a whole word of the code.
  const used = HANDLER_IMPORTS.filter((name) => new RegExp(`\\b${name.split('.').at(-1)}\\b`).test(body));
  return [
    `package ${packageName}.web;`,
    '',
    ...(hasModels ? [`import ${packageName}.model.*;`] : []),
    ...(handlers.length > 0 ? ['import io.swagger.v3.oas.annotations.Operation;'] : []),
    ...used.map((name) => `import ${name};`),
    'import org.springframework.web.bind.annotation.*;',
    '',
    '@RestController',
    `public class ${className} {`,
    body,
    '}',
    '',
  ].join('\n');
}

export const renderApplication = (packageName: string, className: string, description: string | undefined): string =>
  [
    `package ${packageName};`,
    '',
    'import org.springframework.boot.SpringApplication;',
    'import org.springframework.boot.autoconfigure.SpringBootApplication;',
    '',
    `${javaDoc('', description)}@SpringBootApplication`,
    `public class ${className} {`,
    '',
    '  public static void main(String[] args) {',
    `    SpringApplication.run(${className}.class, args);`,
    '  }',
    '}',
    '',
  ].join('\n');

const escapeXml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');

/** Spring Boot 4.2 on Java 25, the versions of utils/reference-projects/java-spring; the jar is always target/app.jar. */
export const renderPom = (serviceName: string, description: string | undefined): string => `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>4.2.0</version>
    <relativePath/>
  </parent>
  <groupId>app</groupId>
  <artifactId>${buildKebabName(serviceName)}</artifactId>
  <version>0.1.0</version>
  <description>${escapeXml(description ?? '')}</description>
  <properties>
    <java.version>25</java.version>
    <springdoc.version>3.2.1</springdoc.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-webmvc</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-validation</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springdoc</groupId>
      <artifactId>springdoc-openapi-starter-webmvc-ui</artifactId>
      <version>\${springdoc.version}</version>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-test</artifactId>
      <scope>test</scope>
    </dependency>
  </dependencies>
  <build>
    <finalName>app</finalName>
    <plugins>
      <plugin>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-maven-plugin</artifactId>
      </plugin>
    </plugins>
  </build>
</project>
`;

// Letters, digits and "_" only: what an environment variable name may hold in every shell.
const ENV_NAME = /[^A-Z0-9_]/g;
// A lower-case letter or digit followed by a capital marks where the next word starts in a camelCase name.
const CAMEL_TO_SNAKE = /([a-z0-9])([A-Z])/g;

// A name that starts with a digit, which no Java identifier or shell variable may.
const STARTS_WITH_DIGIT = /^[0-9]/;

const buildEnvName = (name: string): string => {
  const constant = buildMemberName(name).replace(CAMEL_TO_SNAKE, '$1_$2').toUpperCase().replace(ENV_NAME, '_');
  return STARTS_WITH_DIGIT.test(constant) ? `_${constant}` : constant;
};

/** The variables of one service: name and, for a plaintext one, its value. */
export function collectVariables(spec: Spec, serviceId: string): { key: string; description?: string; value?: string }[] {
  const byKey = new Map<string, { key: string; description?: string; value?: string }>();
  for (const association of Object.values(spec.variableServiceAssociations ?? {})) {
    if (association.serviceId !== serviceId) continue;
    const variable = spec.variables?.[association.variableId];
    if (!variable) continue;
    const key = buildEnvName(variable.name);
    const value = variable.kind === 'secret' ? undefined : (association.overrideValue ?? variable.value);
    byKey.set(key, { key, ...(variable.description ? { description: variable.description } : {}), ...(value ? { value } : {}) });
  }
  return [...byKey.values()].sort((left, right) => left.key.localeCompare(right.key));
}

/**
 * Only fixed text and checked names: no spec value is written into YAML. Unknown JSON fields are refused like NestJS's
 * forbidNonWhitelisted, errors leave as problem details without stack or message, and the API docs stay off until
 * SWAGGER_ENABLED=true (OWASP A02:2025, security misconfiguration).
 */
export const renderApplicationYaml = (serviceName: string): string =>
  [
    'spring:',
    '  application:',
    `    name: ${buildKebabName(serviceName)}`,
    '  jackson:',
    '    deserialization:',
    '      fail-on-unknown-properties: true',
    '  mvc:',
    '    problemdetails:',
    '      enabled: true',
    'server:',
    '  port: ${PORT:8080}',
    '  error:',
    '    include-stacktrace: never',
    '    include-message: never',
    '    include-binding-errors: never',
    'springdoc:',
    '  api-docs:',
    '    enabled: ${SWAGGER_ENABLED:false}',
    '  swagger-ui:',
    '    enabled: ${SWAGGER_ENABLED:false}',
    '',
  ].join('\n');

// A line break, Windows, Unix or a lone carriage return, in a description or value.
const ANY_LINE_BREAK = /\r\n|\r|\n/g;

/** KEY="value" with quotes, backslashes and line breaks escaped, so no value starts a line of its own. */
export function renderEnvExample(variables: { key: string; description?: string; value?: string }[]): string {
  const quote = (value: string) => `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replace(ANY_LINE_BREAK, '\\n')}"`;
  const lines = variables.flatMap((variable) => [
    ...(variable.description ? variable.description.split(ANY_LINE_BREAK).map((line) => `# ${line}`) : []),
    `${variable.key}=${variable.value === undefined ? '' : quote(variable.value)}`,
  ]);
  return [...lines, ''].join('\n');
}

export const GITIGNORE = ['target/', '.idea/', '*.iml', '.env', ''].join('\n');
