import { buildPathSegments, HELPERS } from '@genara-io/plugin-sdk';
import { buildEnumNames, buildNarrowing, findEnum, type SpecEnum } from './enums';
import {
  buildComponentName,
  buildKebabName,
  buildMemberName,
  buildPackageSegment,
  buildTypeName,
  formatCommentText,
  formatStringLiteral,
} from './java';
import { SECURITY_STARTER } from './security';
import type { CheckVariable, ServiceCheck } from './service-check.js';
import { buildSettingLines, type Setting } from './settings';
import { type ClassCalls, NO_CALLS } from './class-calls.js';
import { describeField, describePathText, describeType, type Parameter, type Target } from './values.js';

export type SpecField = {
  name: string;
  parentDataTypeId: string;
  dataTypeId: string;
  isRequired: boolean;
  isArray?: boolean;
  isNullable?: boolean;
  description?: string;
  enumId?: string;
  enumValues?: (string | number)[];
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
  enums?: Record<string, SpecEnum>;
  endpoints: Record<string, SpecEndpoint>;
  endpointResponseDataTypeAssociations: Record<string, { endpointId: string; dataTypeId?: string; httpStatusCode?: number; isArray?: boolean }>;
  variables: Record<string, { name: string; description?: string; value?: string; kind?: string }>;
  variableServiceAssociations: Record<string, { serviceId: string; variableId: string; overrideValue?: string }>;
  functions?: Record<string, { name: string; serviceId: string; description?: string; inputDataTypeId?: string; outputDataTypeId?: string; createdAt?: Date | string }>;
  events?: Record<string, { name: string; payloadDataTypeId?: string; createdAt?: Date | string }>;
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

export const javaDoc = (indent: string, text: string | undefined): string => (text ? `${indent}/** ${formatCommentText(text)} */\n` : '');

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
export function buildFieldType(spec: Spec, field: SpecField, packageName: string): { type: string; imports: string[]; annotations: string[] } {
  const target = spec.dataTypes[field.dataTypeId];
  const isPredefined = target === undefined || target.isPredefined === true;
  const base = isPredefined ? (PREDEFINED_JAVA[target?.name ?? 'UNKNOWN'] ?? PREDEFINED_JAVA.UNKNOWN!) : { type: buildTypeName(target.name), imports: [] };
  const definition = findEnum(spec, field);
  const imports = definition === undefined ? [...base.imports] : [];
  // The values of an enum are the whole rule: a length or a pattern beside them could only refuse one of them.
  const constraints = definition === undefined ? (field.constraints ?? {}) : {};
  let valueType = base.type;
  if (definition !== undefined) {
    valueType = buildEnumNames(spec).get(field.enumId!)!;
    imports.push(`${packageName}.enums.${valueType}`);
  }
  if (valueType === 'String' && constraints.format === 'uuid') {
    valueType = 'UUID';
    imports.push('java.util.UUID');
  }

  const valueAnnotations = buildValueAnnotations(valueType, constraints, imports);
  const narrowing = definition === undefined ? undefined : buildNarrowing(definition, field);
  if (narrowing !== undefined) {
    valueAnnotations.push(narrowing);
    imports.push(`${packageName}.enums.AllowedValues`);
  }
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

/** The component of a record that stands for each of its fields, in their order. */
export function nameComponents(spec: Spec, dataTypeId: string): { field: SpecField; component: string }[] {
  const taken = new Set<string>();
  return listFields(spec, dataTypeId).map((field) => {
    let component = buildComponentName(field.name);
    while (taken.has(component)) component = `${component}_`;
    taken.add(component);
    return { field, component };
  });
}

/**
 * `public record Invoice(@NotNull String id, …) {}` with each component's wire name kept by @JsonProperty, and by
 * @BindParam in a record Spring fills from a query or a form (`isBound`), where the names of JSON do not count.
 */
export function renderRecord(spec: Spec, dataTypeId: string, packageName: string, isBound = false): string {
  const dataType = spec.dataTypes[dataTypeId]!;
  const imports = new Set<string>();
  const components = nameComponents(spec, dataTypeId)
    .map(({ field, component: name }) => {
      const { type, imports: needed, annotations } = buildFieldType(spec, field, packageName);
      for (const entry of needed) imports.add(entry);
      if (name !== field.name) {
        if (isBound) {
          annotations.unshift(`@BindParam(${formatStringLiteral(field.name)})`);
          imports.add('org.springframework.web.bind.annotation.BindParam');
        }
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

/** Every declared type an endpoint of the service or one it calls names, those of `more`, and every type those reach through their fields. */
export function collectServiceTypes(spec: Spec, serviceId: string, called: ReadonlySet<string> = new Set(), more: string[] = []): string[] {
  const pending: string[] = [...more];
  for (const [endpointId, endpoint] of Object.entries(spec.endpoints)) {
    if (endpoint.serviceId !== serviceId && !called.has(endpointId)) continue;
    pending.push(
      // A client takes the values of a path one by one.
      ...[endpoint.bodyDatatypeId, endpoint.queryParamDatatypeId, called.has(endpointId) ? undefined : endpoint.pathParamDatatypeId, endpoint.headerDatatypeId, endpoint.formDatatypeId].filter(
        (id): id is string => id !== undefined,
      ),
    );
    for (const response of Object.values(spec.endpointResponseDataTypeAssociations)) if (response.endpointId === endpointId && response.dataTypeId !== undefined) pending.push(response.dataTypeId);
  }
  return collectReachedTypes(spec, pending).sort((left, right) => spec.dataTypes[left]!.name.localeCompare(spec.dataTypes[right]!.name));
}

/** The declared types among `start` and every one those reach through their fields. */
function collectReachedTypes(spec: Spec, start: string[]): string[] {
  const pending = [...start];
  const found = new Set<string>();
  while (pending.length > 0) {
    const id = pending.pop()!;
    const dataType = spec.dataTypes[id];
    if (found.has(id) || dataType === undefined || dataType.isPredefined === true) continue;
    found.add(id);
    for (const field of Object.values(spec.fields)) if (field.parentDataTypeId === id) pending.push(field.dataTypeId);
  }
  return [...found];
}

/** The types a service reads from a query or a form. */
export const collectBoundTypes = (spec: Spec, serviceId: string): Set<string> =>
  new Set(
    collectReachedTypes(
      spec,
      Object.values(spec.endpoints).flatMap((endpoint) => (endpoint.serviceId === serviceId ? [endpoint.queryParamDatatypeId, endpoint.formDatatypeId].filter((id) => id !== undefined) : [])),
    ),
  );

export const listFields = (spec: Spec, dataTypeId: string | undefined): SpecField[] => Object.values(spec.fields).filter((field) => field.parentDataTypeId === dataTypeId);

/** The field that describes a parameter of a path, where it takes the values of an enum; any other one stays text. */
export const findPathEnum = (spec: Spec, endpoint: SpecEndpoint, name: string): SpecField | undefined =>
  listFields(spec, endpoint.pathParamDatatypeId).find((field) => field.name === name && findEnum(spec, field) !== undefined);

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

export const buildTypeReference = (spec: Spec, dataTypeId: string): string => {
  const dataType = spec.dataTypes[dataTypeId];
  if (dataType === undefined) return 'Object';
  return dataType.isPredefined === true ? (PREDEFINED_JAVA[dataType.name] ?? PREDEFINED_JAVA.UNKNOWN!).type : buildTypeName(dataType.name);
};

/** The Java type an endpoint returns, and the status of that answer. */
export function buildReturnType(spec: Spec, endpointId: string): { type: string; status: number } {
  const responses = Object.values(spec.endpointResponseDataTypeAssociations)
    .filter((entry) => entry.endpointId === endpointId)
    .sort((left, right) => (left.httpStatusCode ?? 200) - (right.httpStatusCode ?? 200));
  const success = responses.find((entry) => (entry.httpStatusCode ?? 200) < 300);
  const type = success?.dataTypeId === undefined ? 'void' : success.isArray === true ? `List<${buildTypeReference(spec, success.dataTypeId)}>` : buildTypeReference(spec, success.dataTypeId);
  return { type, status: success?.httpStatusCode ?? 200 };
}

/** A path in the spelling of Spring, and the names of its parameters: the SDK's reading of it, the same one every guard matches routes with. */
export function buildPathTemplate(path: string): { path: string; names: string[] } {
  const segments = buildPathSegments(path);
  return {
    path: segments.map((segment) => ('param' in segment ? `{${segment.param}}` : segment.text)).join('/'),
    names: segments.flatMap((segment) => ('param' in segment ? [segment.param] : [])),
  };
}

/** The method names of the endpoints of one service, in the order its controller lists them. */
export function buildHandlerNames(endpoints: [string, SpecEndpoint][]): Map<string, string> {
  const taken = new Set<string>();
  return new Map(
    endpoints
      .toSorted(([, left], [, right]) => left.name.localeCompare(right.name) || left.method.localeCompare(right.method))
      .map(([id, endpoint]) => {
        let name = buildMemberName(endpoint.name, 'handle');
        while (taken.has(name)) name = `${name}${buildTypeName(endpoint.method.toLowerCase())}`;
        taken.add(name);
        return [id, name];
      }),
  );
}

/** The fields that give the path of an endpoint its enums. */
export const listPathEnums = (spec: Spec, endpoint: SpecEndpoint): SpecField[] => buildPathTemplate(endpoint.path).names.flatMap((name) => findPathEnum(spec, endpoint, name) ?? []);

/** The parameters of a handler in their order, with the classes they need. */
export function listHandlerParameters(spec: Spec, endpoint: SpecEndpoint, packageName: string): { parameters: Parameter[]; imports: string[] } {
  const parameters: Parameter[] = [];
  const imports: string[] = [];
  const buildTyped = (field: SpecField): string => {
    // Whether it has to be there is said by the annotation of the parameter.
    const { type, annotations, imports: needed } = buildFieldType(spec, { ...field, isRequired: false }, packageName);
    imports.push(...needed);
    return [...annotations, type].join(' ');
  };
  // A path parameter may be called "body" or "query" too; javac allows each name once per method.
  const taken = new Set<string>();
  const claim = (name: string): string => {
    let unique = name;
    while (taken.has(unique)) unique = `${unique}_`;
    taken.add(unique);
    return unique;
  };
  const add = (slot: Parameter['slot'], binding: string, type: string, name: string, target: Target): void => {
    const local = claim(name);
    parameters.push({ slot, local, text: `${binding} ${type} ${local}`, plain: `${type} ${local}`, target });
  };
  const addType = (slot: Parameter['slot'], annotation: string, dataTypeId: string): void => add(slot, `@Valid @${annotation}`, buildTypeReference(spec, dataTypeId), slot, describeType(spec, dataTypeId, slot));
  for (const name of buildPathTemplate(endpoint.path).names) {
    const field = findPathEnum(spec, endpoint, name);
    add('path', `@PathVariable(${formatStringLiteral(name)})`, field === undefined ? 'String' : buildTyped(field), buildMemberName(name, 'path'), field === undefined ? describePathText(name) : describeField(spec, field, packageName));
  }
  if (endpoint.queryParamDatatypeId) addType('query', 'ModelAttribute', endpoint.queryParamDatatypeId);
  for (const field of endpoint.headerDatatypeId === undefined ? [] : listFields(spec, endpoint.headerDatatypeId)) {
    // One by one: Spring has no typed form of all headers that a query of the same name could not fill as well.
    add('header', `@RequestHeader(${field.isRequired ? formatStringLiteral(field.name) : `name = ${formatStringLiteral(field.name)}, required = false`})`, buildTyped(field), buildMemberName(field.name, 'header'), describeField(spec, field, packageName));
  }
  if (endpoint.formDatatypeId) addType('form', 'ModelAttribute', endpoint.formDatatypeId);
  if (endpoint.bodyDatatypeId) addType('body', 'RequestBody', endpoint.bodyDatatypeId);
  return { parameters, imports };
}

/** The last line of a method that answers: javac builds none without a return, and the logic replaces it. */
export const renderAnswer = (returned: string): string[] => (returned === 'void' ? [] : ['    return null;']);

/** One handler: mapping, status, parameters for path, query, header, body and form, and a line per call; with the classes its parameters need. */
function renderHandler(spec: Spec, endpointId: string, endpoint: SpecEndpoint, methodName: string, packageName: string, calls: string[], isInner: boolean): { text: string; imports: string[] } {
  const { type: returned, status } = buildReturnType(spec, endpointId);
  const { path } = buildPathTemplate(endpoint.path);
  const { parameters, imports } = listHandlerParameters(spec, endpoint, packageName);
  const mapping = MAPPING[endpoint.method] ?? 'RequestMapping';
  const target = path === '' ? '' : `(${formatStringLiteral(`/${path}`)})`;
  const methodArgument = mapping === 'RequestMapping' ? `(method = RequestMethod.${endpoint.method}${path === '' ? '' : `, path = ${formatStringLiteral(`/${path}`)}`})` : target;
  const text = [
    javaDoc('  ', endpoint.description || (isInner ? 'Only this app calls it, so it has no route.' : undefined)).trimEnd(),
    isInner ? '' : `  @${mapping}${methodArgument}`,
    isInner || status === 200 || STATUS_CONSTANT[status] === undefined ? '' : `  @ResponseStatus(HttpStatus.${STATUS_CONSTANT[status]})`,
    `  public ${returned} ${methodName}(${parameters.map((parameter) => (isInner ? parameter.plain : parameter.text)).join(', ')}) {`,
    ...calls.map((line) => `    ${line}`),
    ...renderAnswer(returned),
    '  }',
  ]
    .filter((line) => line !== '')
    .join('\n');
  return { text, imports };
}

// The classes a handler may name; only those that one does are imported.
const HANDLER_IMPORTS = [
  'jakarta.validation.Valid',
  'java.math.BigDecimal',
  'java.time.LocalDate',
  'java.util.List',
  'org.springframework.http.HttpStatus',
];

/** The names of `classes` that stand in the code. */
export const listUsed = (classes: string[], code: string): string[] =>
  // The class name as a whole word of the code.
  classes.filter((name) => new RegExp(`\\b${name.split('.').at(-1)}\\b`).test(code));

/** Which endpoints of the service a controller has, and which of them no route leads to; all and none in a service of its own. */
type ControllerScope = { endpointIds?: ReadonlySet<string>; innerIds?: ReadonlySet<string> };

/** One controller per service, every handler with a line per connection to something else, and `return null` where it answers. */
export function renderController(spec: Spec, serviceId: string, packageName: string, className: string, hasModels: boolean, calls: ClassCalls = NO_CALLS, { endpointIds, innerIds }: ControllerScope = {}): string {
  const names = buildHandlerNames(Object.entries(spec.endpoints).filter(([, endpoint]) => endpoint.serviceId === serviceId));
  const handlers = [...names]
    .filter(([id]) => endpointIds?.has(id) ?? true)
    .map(([id, name]) => renderHandler(spec, id, spec.endpoints[id]!, name, packageName, calls.lines.get(`endpoint:${id}`) ?? [], innerIds?.has(id) ?? false));
  const body = handlers.map(({ text }) => text).join('\n\n');
  const used = [...new Set([...listUsed(HANDLER_IMPORTS, body), ...handlers.flatMap(({ imports }) => imports), ...calls.imports])].sort();
  return [
    `package ${packageName}.web;`,
    '',
    ...(hasModels || calls.usesModels ? [`import ${packageName}.model.*;`] : []),
    ...used.map((name) => `import ${name};`),
    'import org.springframework.web.bind.annotation.*;',
    '',
    '@RestController',
    `public class ${className} {`,
    ...calls.head,
    body,
    '}',
    '',
  ].join('\n');
}

export const renderApplication = (packageName: string, className: string, description: string | undefined, hasSettings = false): string =>
  [
    `package ${packageName};`,
    '',
    'import org.springframework.boot.SpringApplication;',
    'import org.springframework.boot.autoconfigure.SpringBootApplication;',
    ...(hasSettings ? ['import org.springframework.boot.context.properties.ConfigurationPropertiesScan;'] : []),
    '',
    `${javaDoc('', description)}@SpringBootApplication`,
    ...(hasSettings ? ['@ConfigurationPropertiesScan'] : []),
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
export const renderPom = (serviceName: string, description: string | undefined, isChecked = false, clientDependencies = ''): string => `<?xml version="1.0" encoding="UTF-8"?>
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
${isChecked ? SECURITY_STARTER : ''}${clientDependencies}    <dependency>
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

/** The variables of one service: name and, for a plaintext one, its value; `missing` are those the check and the calls need and the model lacks. */
export function collectVariables(spec: Spec, serviceId: string, missing: CheckVariable[] = []): { key: string; description?: string; value?: string }[] {
  const byKey = new Map<string, { key: string; description?: string; value?: string }>(missing.map((variable) => [variable.key, variable]));
  for (const association of Object.values(spec.variableServiceAssociations ?? {})) {
    if (association.serviceId !== serviceId) continue;
    const variable = spec.variables?.[association.variableId];
    if (!variable) continue;
    const key = HELPERS.constant(variable.name);
    const value = variable.kind === 'secret' ? undefined : (association.overrideValue ?? variable.value);
    byKey.set(key, { key, ...(variable.description ? { description: variable.description } : {}), ...(value ? { value } : {}) });
  }
  return [...byKey.values()].sort((left, right) => left.key.localeCompare(right.key));
}

/** The variables the code of the service reads: those of the model without `own`, the ones application.yml puts to a use itself. */
export function listSettings(spec: Spec, serviceId: string, own: string[]): Setting[] {
  const settings = new Map<string, Setting>();
  for (const association of Object.values(spec.variableServiceAssociations ?? {})) {
    const variable = association.serviceId === serviceId ? spec.variables?.[association.variableId] : undefined;
    if (variable === undefined) continue;
    const key = HELPERS.constant(variable.name);
    if (own.includes(key)) continue;
    settings.set(key, { key, isSecret: settings.get(key)?.isSecret === true || variable.kind === 'secret' || variable.kind === 'file' });
  }
  return [...settings.values()].sort((left, right) => (left.key < right.key ? -1 : 1));
}

/** Secrets a deployment mounts as files, one per variable; a variable that is set wins over its file. */
const SECRET_FILES = ['  config:', '    import: "optional:configtree:${SECRETS_DIR:/run/secrets}/"'];

/** Whose tokens the service takes; without the two variables it does not start. */
const buildTokenSettings = (audience: string): string[] => [
  '  security:',
  '    oauth2:',
  '      resourceserver:',
  '        jwt:',
  '          issuer-uri: ${AUTH_ISSUER}',
  '          jwk-set-uri: ${AUTH_JWKS_URL}',
  `          audiences: ${audience}`,
  '          jws-algorithms: RS256,ES256',
];

type YamlParts = { check?: ServiceCheck; clientSettings?: string[]; settings?: Setting[]; hasSecrets?: boolean };

/**
 * Only fixed text and checked names: no spec value is written into YAML. Unknown JSON fields are refused like NestJS's
 * forbidNonWhitelisted, and errors leave as problem details without stack or message (OWASP A02:2025, security misconfiguration).
 */
export const renderApplicationYaml = (serviceName: string, { check, clientSettings = [], settings = [], hasSecrets = false }: YamlParts = {}): string =>
  [
    'spring:',
    '  application:',
    `    name: ${buildKebabName(serviceName)}`,
    ...(hasSecrets ? SECRET_FILES : []),
    ...clientSettings,
    '  jackson:',
    '    deserialization:',
    '      fail-on-unknown-properties: true',
    // Else 10.5 would pass as 10.
    '      accept-float-as-int: false',
    '  mvc:',
    '    problemdetails:',
    '      enabled: true',
    ...(check ? buildTokenSettings(check.audience) : []),
    'server:',
    // An empty address is none: the app listens on every one.
    '  address: ${HOST:}',
    '  port: ${PORT:8080}',
    '  error:',
    '    include-stacktrace: never',
    '    include-message: never',
    '    include-binding-errors: never',
    ...buildSettingLines(settings),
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
