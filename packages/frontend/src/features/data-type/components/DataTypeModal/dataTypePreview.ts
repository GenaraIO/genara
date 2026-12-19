import {
  declarationVocabulary,
  filterApplicableConstraints,
  filterApplicableFormats,
  previewConstraintIssues,
  previewDeclaration,
  previewDeclarationNotices,
  renderDeclaration,
  resolveConstraintTarget,
  TYPESCRIPT,
  TYPESCRIPT_BUILTINS,
  type ConstraintFormat,
  type ConstraintName,
  type DeclarationContributor,
  type DeclarationNotice,
  type FieldConstraints,
  type PreviewStyleRef,
  type SkippedConstraint,
} from "@genara-io/plugin-sdk/declaration";
import type { ContributedDeclarationStyle, PluginCatalogStatus } from "@/features/plugin";
import { translate, type ErrorCode } from "@/i18n";
import type { DeclarationRef } from "@core/schemas/data-type";

export enum DeclarationStyle {
  Interface = "interface",
  Type = "type",
  Enum = "enum",
  EnumConstant = "enum-constant",
  EnumConstantLower = "enum-constant-lower",
  EnumPascal = "enum-pascal",
  EnumNumeric = "enum-numeric",
}

/** The spellings of an enum, as the picker lists them; each is a built-in style of its own. */
export const ENUM_NOTATIONS = [
  DeclarationStyle.Enum,
  DeclarationStyle.EnumConstant,
  DeclarationStyle.EnumConstantLower,
  DeclarationStyle.EnumPascal,
  DeclarationStyle.EnumNumeric,
] as const;

export type EnumNotation = (typeof ENUM_NOTATIONS)[number];

export const isEnumStyle = (ref: DeclarationStyleRef | undefined): boolean =>
  ref?.kind === "builtin" && (ENUM_NOTATIONS as readonly string[]).includes(ref.style);

/** One member the way a notation writes it, rendered by the generator's own renderer. */
export function formatEnumSample(style: EnumNotation): string {
  const member = { name: "last login", isArray: false, isRequired: true, resolved: { type: "string", imports: [], annotations: [] } };
  return renderDeclaration(TYPESCRIPT_BUILTINS[style]!, [member], TYPESCRIPT).split("\n")[1]!.trim();
}

export type DeclarationStyleRef = DeclarationRef;

export type MissingStyleReason = "plugin-removed" | "catalog-unavailable";

export type ResolvedDeclarationStyle =
  | { kind: "builtin"; style: DeclarationStyle }
  | { kind: "plugin"; contributed: ContributedDeclarationStyle };

export type DeclarationStyleState =
  | ResolvedDeclarationStyle
  | { kind: "loading" }
  | { kind: "missing"; reason: MissingStyleReason };

const BUILTIN_STYLES = new Set<string>(Object.values(DeclarationStyle));

export const builtinRef = (style: DeclarationStyle): DeclarationStyleRef => ({
  kind: "builtin",
  style,
});

export const pluginRef = (contributed: ContributedDeclarationStyle): DeclarationStyleRef => ({
  kind: "plugin",
  style: contributed.id,
  pluginId: contributed.pluginId,
});

export const sameStyle = (a: DeclarationStyleRef, b: DeclarationStyleRef): boolean =>
  a.kind === b.kind &&
  a.style === b.style &&
  (a.kind !== "plugin" || a.pluginId === (b as { pluginId: string }).pluginId);

/** Undefined means the stored style resolves to nothing — the caller keeps the raw value. */
export function refFromStored(
  style: string | null | undefined,
  pluginId: string | null | undefined,
  contributed: ContributedDeclarationStyle[],
): DeclarationStyleRef | undefined {
  if (!style) return undefined;
  if (pluginId) return { kind: "plugin", style, pluginId };
  if (BUILTIN_STYLES.has(style)) return { kind: "builtin", style };

  const legacy = contributed.find((entry) => entry.id === style);
  return legacy ? pluginRef(legacy) : undefined;
}

export const missingStyleErrorCode = (reason: MissingStyleReason): ErrorCode =>
  reason === "catalog-unavailable"
    ? "ERR_CLIENT_DECLARATION_STYLE_CATALOG_UNAVAILABLE"
    : "ERR_CLIENT_DATA_TYPE_DECLARATION_STYLE_UNKNOWN";

export function resolveDeclarationStyle(
  ref: DeclarationStyleRef | undefined,
  contributed: ContributedDeclarationStyle[],
  catalog: PluginCatalogStatus,
): DeclarationStyleState {
  if (ref?.kind === "builtin") {
    if (BUILTIN_STYLES.has(ref.style))
      return { kind: "builtin", style: ref.style as DeclarationStyle };
  } else if (ref) {
    // Both ids: a namesake from another plugin renders differently.
    const plugin = contributed.find(
      (entry) => entry.id === ref.style && entry.pluginId === ref.pluginId,
    );
    if (plugin) return { kind: "plugin", contributed: plugin };
  }

  if (catalog === "loading") return { kind: "loading" };

  return {
    kind: "missing",
    reason:
      catalog === "unavailable" ? "catalog-unavailable" : "plugin-removed",
  };
}

export interface PreviewField {
  name: string;
  type: string;
  isRequired: boolean;
  isNullable?: boolean;
  isArray: boolean;
  constraints?: FieldConstraints | null;
}

// The SDK takes no null: a cleared field simply has none.
const buildSdkFields = (fields: PreviewField[]) =>
  fields.map(({ constraints, ...field }) => (constraints ? { ...field, constraints } : field));

const styleRef = (resolved: ResolvedDeclarationStyle): PreviewStyleRef =>
  resolved.kind === "plugin"
    ? {
        kind: "plugin",
        pluginId: resolved.contributed.pluginId,
        style: resolved.contributed.id,
      }
    : { kind: "builtin", style: resolved.style };

const styleLabel = (resolved: ResolvedDeclarationStyle): string =>
  resolved.kind === "plugin" ? resolved.contributed.label : resolved.style;

/** Renders exactly what the generator writes; an unmapped type shows the error the export would fail with. */
export function generatePreview(
  name: string,
  resolved: ResolvedDeclarationStyle,
  fields: PreviewField[],
  contributors: DeclarationContributor[] = [],
): string {
  try {
    const code = previewDeclaration({ ref: styleRef(resolved), contributors, name, fields: buildSdkFields(fields) });
    return code ?? translate("dataType", "preview.noShape", { style: styleLabel(resolved) });
  } catch (error) {
    return `// ${error instanceof Error ? error.message : String(error)}`;
  }
}


/** Which constraints a field of this type can carry; TypeScript is the language the editor speaks. */
export function findApplicableConstraints(
  type: string,
  isArray: boolean,
  contributors: DeclarationContributor[] = [],
): ConstraintName[] {
  const vocabulary = declarationVocabulary(TYPESCRIPT, contributors);
  return filterApplicableConstraints(resolveConstraintTarget(vocabulary, type), isArray);
}

/** Which formats a field of this type can carry: every one on text, only `date` on a DATE. */
export function findApplicableFormats(type: string, contributors: DeclarationContributor[] = []): readonly ConstraintFormat[] {
  const vocabulary = declarationVocabulary(TYPESCRIPT, contributors);
  return filterApplicableFormats(resolveConstraintTarget(vocabulary, type));
}

/** What the chosen style writes other than the spec says: collisions, renames, null it cannot say, type fallbacks. */
export function findDeclarationNotices(
  state: DeclarationStyleState,
  fields: PreviewField[],
  contributors: DeclarationContributor[] = [],
): DeclarationNotice[] {
  if (state.kind === "loading" || state.kind === "missing") return [];
  try {
    return previewDeclarationNotices({ ref: styleRef(state), contributors, fields: buildSdkFields(fields) });
  } catch {
    // The preview shows the same failure as text.
    return [];
  }
}

/** The newer version of the style's plugin the catalog offers. */
export type StyleUpdate = { installed: string; latest: string };

/** A left-out rule; `update` is set when the newer version of the style's plugin generates it. */
export type ConstraintIssue = SkippedConstraint & { update?: StyleUpdate };

/** Marks each rule the installed version leaves out and the catalog's version generates. */
export function markUpdateFixes(
  installed: Map<string, SkippedConstraint[]>,
  latest: Map<string, SkippedConstraint[]>,
  update: StyleUpdate,
): Map<string, ConstraintIssue[]> {
  return new Map(
    [...installed].map(([field, skipped]) => {
      const stillSkipped = new Set((latest.get(field) ?? []).map((issue) => issue.name));
      return [
        field,
        skipped.map((issue) =>
          issue.reason === "unsupported" && !stillSkipped.has(issue.name) ? { ...issue, update } : issue,
        ),
      ];
    }),
  );
}

/** Per field name, the stored constraints the chosen style leaves out of the generated code. */
export function findConstraintIssues(
  state: DeclarationStyleState,
  fields: PreviewField[],
  contributors: DeclarationContributor[] = [],
): Map<string, SkippedConstraint[]> {
  if (state.kind === "loading" || state.kind === "missing") return new Map();
  try {
    const issues = previewConstraintIssues({ ref: styleRef(state), contributors, fields: buildSdkFields(fields) });
    return new Map(issues.map((entry) => [entry.field, entry.skipped]));
  } catch {
    // The preview shows the same failure as text; the editor then just has no hints.
    return new Map();
  }
}
