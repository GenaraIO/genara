import { declarationStyleRef, resolveServiceEndpoints, type PluginManifestV2, type ResolvedEndpoint } from '@genara-io/plugin-sdk';
import {
  declarationConstraintMappings,
  declarationImports,
  declarationVocabulary,
  formatPythonImports,
  LANGUAGE_PROFILES,
  PYTHON,
  PYTHON_LANGUAGE,
  renderModelDeclaration,
  resolveConstraints,
  resolveConstraintTarget,
  resolveDeclaration,
  resolveRenderedTypeId,
  resolveType,
  type ModelDeclarationSpec,
  type PreviewField,
  type PreviewStyleRef,
} from '@genara-io/plugin-sdk/declaration';
import { planEnums, renderEnumClass } from './enums';
import type { Spec } from './spec';

/** FastAPI reads every body through Pydantic, so a style that cannot render Python falls back here. */
const FALLBACK: PreviewStyleRef = { kind: 'plugin', pluginId: 'genara/pydantic', style: 'pydantic' };

/**
 * For an installed genara/pydantic older than 1.13.0, which has no alias of its own. A renamed field
 * keeps its JSON key as the alias: FastAPI validates and serialises a model by alias.
 * Field-level metadata, so it wraps the whole type: inside a union member pydantic ignores it.
 */
const PYDANTIC_ALIAS = {
  aliasTemplate: 'Annotated[{type}, Field(alias={alias})]',
  aliasImports: ['from typing import Annotated', 'from pydantic import ConfigDict, Field'],
  aliasConfig: '    model_config = ConfigDict(validate_by_name=True, serialize_by_alias=True)',
};

/** The style a data type renders in: its own when that one speaks Python, else Pydantic. */
export function pickStyle(
  dataType: { declarationStyle?: string; declarationStylePlugin?: string },
  manifests: readonly PluginManifestV2[],
): PreviewStyleRef {
  const ref = declarationStyleRef(dataType.declarationStyle, dataType.declarationStylePlugin);
  if (ref === undefined) return FALLBACK;

  // `dataclass` is a Python built-in, unknown to the host default the SDK checks first.
  if (ref.kind !== 'plugin' && ref.style in (LANGUAGE_PROFILES[PYTHON_LANGUAGE]?.builtins ?? {})) {
    return { kind: 'builtin', style: ref.style };
  }

  const owner =
    ref.kind === 'plugin'
      ? manifests.find((manifest) => manifest.id === ref.pluginId)
      : manifests.find((manifest) =>
          (manifest.contributes.declarationStyles ?? []).some((style) => style.id === ref.style),
        );
  const declaration = owner?.contributes.modelDeclaration;
  if (owner === undefined || declaration?.language !== PYTHON_LANGUAGE || declaration.id !== ref.style) return FALLBACK;
  return { kind: 'plugin', pluginId: owner.id, style: ref.style };
}

/** The spec name a field type renders under: `STRING` for a predefined type, else its class name. */
function readTypeName(spec: Spec, dataTypeId: string): string {
  const dataType = spec.dataTypes[dataTypeId];
  if (dataType === undefined) return 'UNKNOWN';
  return dataType.isPredefined === true ? dataType.name : PYTHON.typeName(dataType.name);
}

const isProjectType = (spec: Spec, dataTypeId: string): boolean => {
  const dataType = spec.dataTypes[dataTypeId];
  return dataType !== undefined && dataType.isPredefined !== true;
};

const collectChildren = (spec: Spec, dataTypeId: string): string[] =>
  Object.values(spec.fields)
    .filter((field) => field.parentDataTypeId === dataTypeId && isProjectType(spec, field.dataTypeId))
    .map((field) => field.dataTypeId);

/** Every project type the service's routes name, directly or through a field; of a `called` route what a client sends and reads. */
export function collectServiceTypes(spec: Spec, serviceId: string, called: ResolvedEndpoint[] = []): string[] {
  const roots: string[] = [];
  for (const { inputs, success, others } of [...resolveServiceEndpoints(spec, serviceId), ...called.map((endpoint) => ({ ...endpoint, others: [] }))]) {
    const responses = [...(success === undefined ? [] : [success]), ...others].sort((left, right) => left.status - right.status);
    for (const dataType of [inputs.body, inputs.query, inputs.path, inputs.headers, inputs.form, ...responses.map((response) => response.dataType)]) {
      if (dataType !== undefined && !dataType.isPredefined) roots.push(dataType.id);
    }
  }
  return roots;
}

/**
 * Dependencies before dependants, so a class never names one defined below it. A cycle cannot be
 * ordered; it is reported so the file can defer its annotations instead.
 */
export function orderTypes(spec: Spec, roots: string[]): { order: string[]; cyclic: boolean } {
  const order: string[] = [];
  const state = new Map<string, 'open' | 'done'>();
  let cyclic = false;

  for (const root of roots) {
    const stack: { id: string; expanded: boolean }[] = [{ id: root, expanded: false }];
    while (stack.length > 0) {
      const top = stack.pop()!;
      if (top.expanded) {
        state.set(top.id, 'done');
        order.push(top.id);
        continue;
      }
      if (state.has(top.id)) continue;
      state.set(top.id, 'open');
      stack.push({ id: top.id, expanded: true });

      for (const child of collectChildren(spec, top.id).reverse()) {
        if (state.get(child) === 'open') cyclic = true;
        if (!state.has(child)) stack.push({ id: child, expanded: false });
      }
    }
  }
  return { order, cyclic };
}

/** Types FastAPI reads as path, query, header or form models — which it only does for a Pydantic BaseModel. */
export function collectParameterModels(spec: Spec, serviceId: string, called: ResolvedEndpoint[] = []): Set<string> {
  const ids = new Set<string>();
  for (const { inputs } of [...resolveServiceEndpoints(spec, serviceId), ...called]) {
    for (const dataType of [inputs.path, inputs.query, inputs.headers, inputs.form]) {
      if (dataType !== undefined) ids.add(dataType.id);
    }
  }
  return ids;
}

/** How a data type is written in Python: the style, and the language with it. */
export function pickDeclaration(spec: Spec, id: string, manifests: readonly PluginManifestV2[], parameterModels: ReadonlySet<string>): NonNullable<ReturnType<typeof resolveDeclaration>> & { declaration: ModelDeclarationSpec } {
  const dataType = spec.dataTypes[id]!;
  const own = pickStyle(dataType, manifests);
  // A dataclass as `Annotated[X, Query()]` reads as ONE parameter named after the argument.
  const style = parameterModels.has(id) && own.style !== FALLBACK.style ? FALLBACK : own;
  const resolved = resolveDeclaration(style, manifests, PYTHON_LANGUAGE);
  if (resolved === undefined) throw new Error(`no Python declaration renders data type "${dataType.name}"`);
  const declaration = resolved.spec.id === FALLBACK.style && resolved.spec.aliasTemplate === undefined ? { ...resolved.spec, ...PYDANTIC_ALIAS } : resolved.spec;
  return { ...resolved, declaration };
}

/** `app/schemas.py`: the enums, then one declaration per type, each in its own style, imports merged on top; `more` are the types of functions and events. */
export function renderSchemas(spec: Spec, serviceId: string, manifests: readonly PluginManifestV2[], called: ResolvedEndpoint[] = [], more: string[] = []): string {
  const { order, cyclic } = orderTypes(spec, [...collectServiceTypes(spec, serviceId, called), ...more]);
  const parameterModels = collectParameterModels(spec, serviceId, called);
  const imports = new Set<string>();
  const blocks: string[] = [];
  const enums = planEnums(spec);
  const usedEnums = new Set<string>();

  for (const id of order) {
    const dataType = spec.dataTypes[id]!;
    const { profile, declaration } = pickDeclaration(spec, id, manifests, parameterModels);
    const vocabulary = declarationVocabulary(profile, manifests);
    const constraintMappings = declarationConstraintMappings(profile, manifests);
    const target = declaration.strategy ? profile.target(declaration.strategy) : profile.target();

    // Known to the vocabulary like any other type; `opaque`, since the values are the whole rule and a length says nothing more.
    const useEnum = (fieldId: string): string | undefined => {
      // The fields of an enum type are its members and have no type.
      const plan = declaration.kind === 'enum' ? undefined : enums.get(fieldId);
      if (plan === undefined) return undefined;
      const type = `enum ${plan.className}`;
      vocabulary.set(type, { id: type, label: plan.className, semantics: 'opaque', source: 'genara/fastapi', mappings: { [PYTHON_LANGUAGE]: { type: plan.className } } });
      usedEnums.add(plan.className);
      return type;
    };

    const fields: PreviewField[] = Object.entries(spec.fields)
      .filter(([, field]) => field.parentDataTypeId === id)
      .map(([fieldId, field]) => ({
        name: field.name,
        type: useEnum(fieldId) ?? readTypeName(spec, field.dataTypeId),
        isArray: field.isArray === true,
        isRequired: field.isRequired,
        ...(field.isNullable === true ? { isNullable: true } : {}),
        ...(field.constraints ? { constraints: field.constraints } : {}),
      }));

    const declared = fields.map((field) => {
      const type = resolveRenderedTypeId(vocabulary, field.type, field.constraints);
      const known = vocabulary.has(type) ? type : type.toUpperCase();
      const constraints = resolveConstraints({
        constraints: field.constraints,
        mappings: constraintMappings,
        target,
        valueTarget: resolveConstraintTarget(vocabulary, type),
        isArray: field.isArray,
        literals: profile,
        acceptsChecks: declaration.constraintTemplate !== undefined,
      });
      return {
        name: field.name,
        isArray: field.isArray,
        isRequired: field.isRequired,
        ...(field.isNullable === true ? { isNullable: true } : {}),
        resolved: vocabulary.has(known)
          ? resolveType(vocabulary, known, target)
          : { type: profile.typeName(field.type), imports: [], annotations: [] },
        ...(constraints ? { constraints } : {}),
      };
    });

    for (const line of declarationImports(declaration, declared, profile)) imports.add(line);
    blocks.push(
      renderModelDeclaration(declaration, dataType.name, fields, vocabulary, profile, constraintMappings),
    );
  }

  const plans = [...new Map([...enums.values()].map((plan) => [plan.className, plan])).values()].filter((plan) => usedEnums.has(plan.className)).sort((left, right) => left.className.localeCompare(right.className));
  const classes = plans.map(renderEnumClass);
  for (const { statement } of classes) imports.add(statement);
  blocks.unshift(...classes.map(({ text }) => text));

  // A cycle cannot be ordered; deferred annotations let each class name the other.
  if (cyclic) imports.add('from __future__ import annotations');
  if (blocks.length === 0) return '"""Data types of this service. Its routes name none yet."""\n';
  return `${formatPythonImports(imports)}\n\n\n${blocks.join('\n\n\n')}\n`;
}
