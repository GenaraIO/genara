import {
  matches,
  type ArtifactSpec,
  type ContentNode,
  type IterableSource,
  type PluginBundleV3,
  type SubTemplate,
} from './directives.js';
import { fill, type Scope } from './placeholders.js';
import {
  dataTypesOf,
  endpointsOf,
  type DataTypeSpec,
  type EndpointSpec,
  type FieldSpec,
  type ProjectSpec,
} from '@genara-io/declaration';

export type RenderContext = {
  spec: ProjectSpec;
  serviceId: string;
  options: Record<string, unknown>;
  enabledPluginIds: string[];
  /** Resolved per data type by the generator, never by the template. */
  declarationByDataType?: Record<string, unknown>;
};

export type RenderedFile = { path: string; content: string; pluginId: string };

export type RenderReport = {
  files: RenderedFile[];
  /** Placeholders no helper could resolve; an abort reason, not a warning. */
  unresolved: string[];
};

const MAX_SUB_TEMPLATE_DEPTH = 8;

const scopeOfField = (field: FieldSpec, dataType: DataTypeSpec): Scope => ({
  'field.name': field.name,
  'field.type': field.dataTypeId,
  'field.isRequired': field.isRequired,
  'field.isArray': field.isArray,
  'field.pii': field.pii ?? false,
  'field.generated': field.generated ?? false,
  name: field.name,
  type: field.dataTypeId,
  owner: dataType.name,
});

const scopeOfDataType = (dataType: DataTypeSpec): Scope => ({
  'dataType.name': dataType.name,
  'dataType.id': dataType.id,
  'dataType.fieldCount': dataType.fields.length,
  'dataType.style': dataType.declarationStyle ?? '',
  'dataType.stylePlugin': dataType.declarationStylePlugin ?? '',
  name: dataType.name,
  typeName: dataType.name,
  TypeName: dataType.name,
});

const scopeOfEndpoint = (endpoint: EndpointSpec): Scope => ({
  'endpoint.path': endpoint.path,
  'endpoint.method': endpoint.method,
  'endpoint.operation': endpoint.operation,
  'endpoint.requiresAuth': endpoint.requiresAuth ?? false,
  path: endpoint.path,
  method: endpoint.method,
  Method: endpoint.method.charAt(0) + endpoint.method.slice(1).toLowerCase(),
  operation: endpoint.operation,
});

function collection(source: IterableSource, context: RenderContext, scope: Scope): Scope[] {
  const { spec, serviceId } = context;

  switch (source) {
    case 'dataType':
      return dataTypesOf(spec, serviceId).map(scopeOfDataType);

    case 'endpoint':
      return endpointsOf(spec, serviceId).map(scopeOfEndpoint);

    case 'service':
      return spec.services.map((service) => ({
        'service.name': service.name,
        'service.port': service.port ?? 0,
        name: service.name,
      }));

    case 'enabledPlugin':
      return context.enabledPluginIds.map((id) => ({ 'plugin.id': id, name: id }));

    case 'field':
    case 'requiredField':
    case 'optionalField': {
      // Fields are only iterable inside a data type — the enclosing scope names which one.
      const owner = dataTypesOf(spec, serviceId).find(
        (dataType) => dataType.name === scope['dataType.name'],
      );
      if (!owner) return [];

      const fields = owner.fields.filter((field) =>
        source === 'requiredField'
          ? field.isRequired
          : source === 'optionalField'
            ? !field.isRequired
            : true,
      );
      return fields.map((field) => scopeOfField(field, owner));
    }
  }
}

function renderNode(
  node: ContentNode,
  context: RenderContext,
  scope: Scope,
  subTemplates: Record<string, SubTemplate>,
  unresolved: string[],
  depth = 0,
): string {
  if (typeof node === 'string') {
    const result = fill(node, scope);
    unresolved.push(...result.unresolved);
    return result.text;
  }

  switch (node.kind) {
    case 'text': {
      const result = fill(node.value, scope);
      unresolved.push(...result.unresolved);
      return result.text;
    }

    case 'lines': {
      const value = context.options[node.fromOption];
      const lines = Array.isArray(value) && value.length > 0 ? value : (node.fallback ?? []);
      return lines.map(String).join('\n');
    }

    case 'json-object': {
      const picked = Object.fromEntries(
        node.fromOptions
          .filter((key) => context.options[key] !== undefined)
          .map((key) => [key, context.options[key]]),
      );
      return `${node.prefix ?? ''}${JSON.stringify(picked, null, 2)}${node.suffix ?? '\n'}`;
    }

    case 'concat':
      return node.parts
        .map((part) => renderNode(part, context, scope, subTemplates, unresolved, depth))
        .join('');

    case 'indent': {
      const rendered = renderNode(node.body, context, scope, subTemplates, unresolved, depth);
      const padding = ' '.repeat(node.by);
      return rendered
        .split('\n')
        .map((line) => (line.trim().length === 0 ? line : padding + line))
        .join('\n');
    }

    case 'when': {
      const hit = node.cases.find((entry) => matches(entry.condition, scope));
      const branch = hit?.then ?? node.otherwise;
      return branch === undefined
        ? ''
        : renderNode(branch, context, scope, subTemplates, unresolved, depth);
    }

    case 'use': {
      if (depth >= MAX_SUB_TEMPLATE_DEPTH) {
        throw new Error(
          `sub-template nesting exceeded ${MAX_SUB_TEMPLATE_DEPTH} at "${node.template}" — sub-templates are not recursive`,
        );
      }

      const template = subTemplates[node.template];
      if (!template) throw new Error(`unknown sub-template "${node.template}"`);

      // Arguments are filled against the caller's scope first, so `with: { op: "{operation}" }`
      // passes the value rather than the literal token.
      const args: Scope = {};
      for (const [key, raw] of Object.entries(node.with ?? {})) {
        const result = fill(raw, scope);
        unresolved.push(...result.unresolved);
        args[key] = result.text;
      }

      const missing = (template.params ?? []).filter((param) => args[param] === undefined);
      if (missing.length > 0) {
        throw new Error(`sub-template "${node.template}" missing parameter(s) ${missing.join(', ')}`);
      }

      return renderNode(
        template.body,
        context,
        { ...scope, ...args },
        subTemplates,
        unresolved,
        depth + 1,
      );
    }

    case 'forEach': {
      const items = collection(node.over, context, scope)
        .map((item) => ({ ...scope, ...item }))
        .filter((item) => matches(node.when, item));

      if (items.length === 0) {
        return node.empty === undefined
          ? ''
          : renderNode(node.empty, context, scope, subTemplates, unresolved, depth);
      }

      return items
        .map((item) => renderNode(node.body, context, item, subTemplates, unresolved, depth))
        .join(node.join ?? '');
    }
  }
}

function renderArtifact(
  artifact: ArtifactSpec,
  context: RenderContext,
  pluginId: string,
  subTemplates: Record<string, SubTemplate>,
  unresolved: string[],
): RenderedFile[] {
  const scopes: Scope[] = artifact.forEach
    ? collection(artifact.forEach, context, {})
    : [{ 'service.id': context.serviceId }];

  return scopes
    .filter((scope) => matches(artifact.when, scope))
    .map((scope) => {
      const path = fill(artifact.path, scope);
      unresolved.push(...path.unresolved);

      return {
        path: path.text,
        content: renderNode(artifact.content, context, scope, subTemplates, unresolved),
        pluginId,
      };
    });
}

export function renderBundle(
  bundle: PluginBundleV3,
  context: RenderContext,
  pluginId: string,
): RenderReport {
  const unresolved: string[] = [];
  const subTemplates = bundle.subTemplates ?? {};

  const files = (bundle.artifacts ?? []).flatMap((artifact) =>
    renderArtifact(artifact, context, pluginId, subTemplates, unresolved),
  );

  return { files, unresolved: [...new Set(unresolved)] };
}

/** Two plugins writing the same path is a conflict, not a race — reported, never resolved. */
export function fileConflicts(files: RenderedFile[]): string[] {
  const byPath = new Map<string, Set<string>>();
  for (const file of files) {
    const owners = byPath.get(file.path) ?? new Set<string>();
    owners.add(file.pluginId);
    byPath.set(file.path, owners);
  }

  return [...byPath.entries()]
    .filter(([, owners]) => owners.size > 1)
    .map(([path, owners]) => `${path} claimed by ${[...owners].sort().join(', ')}`);
}
