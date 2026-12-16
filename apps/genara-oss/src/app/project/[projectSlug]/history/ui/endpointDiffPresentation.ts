import type { DiffLine, FieldDiff } from "@/features/project";
import { translate } from "@/i18n";
import { toDiffLines } from "./historyPresentation";

type RawDataTypeRef = { id?: string; name?: string } | null;

type RawResponseAssociation = {
  id?: string;
  httpStatusCode: number;
  dataTypeId: string;
  isArray?: boolean;
  isPredefinedDataType?: boolean;
  dataType?: RawDataTypeRef;
};

export type TypeNameResolver = (id: string) => string;

const PARAMETER_FIELD_KEYS = {
  bodyDatatypeId: "diff.requestBody",
  formDatatypeId: "diff.formData",
  queryParamDatatypeId: "diff.queryParams",
  pathParamDatatypeId: "diff.pathParams",
  headerDatatypeId: "diff.headers",
} as const;
const VERB_KEY = { add: "diff.added", remove: "diff.removed", change: "diff.changed" } as const;

// "added request body" in English, "Request-Body hinzugefügt" in German: the template decides the order.
export const verbLabel = (kind: keyof typeof VERB_KEY, what: string): string =>
  translate("history", VERB_KEY[kind], { what });


export type EndpointDiffLine = {
  kind: "add" | "remove" | "change";
  text: string;
  label: string;
};

export type EndpointDiff = {
  lines: EndpointDiffLine[];
};

function resolveResponseType(assoc: RawResponseAssociation, resolve: TypeNameResolver): string {
  if (assoc.isPredefinedDataType) return assoc.dataTypeId;
  return assoc.dataType?.name ?? (assoc.dataTypeId ? resolve(assoc.dataTypeId) : translate("history", "diff.unknown"));
}

function responseSignature(assoc: RawResponseAssociation, resolve: TypeNameResolver): string {
  const type = resolveResponseType(assoc, resolve);
  return assoc.isArray ? `${type}[]` : type;
}

function responseKey(assoc: RawResponseAssociation): string {
  return assoc.id ?? `${assoc.httpStatusCode}:${assoc.dataTypeId}`;
}

function diffResponseProps(
  before: RawResponseAssociation,
  after: RawResponseAssociation,
  resolve: TypeNameResolver,
): DiffLine[] {
  const lines: DiffLine[] = [];

  if (before.httpStatusCode !== after.httpStatusCode) {
    lines.push({
      kind: "change",
      field: "status",
      from: String(before.httpStatusCode),
      to: String(after.httpStatusCode),
    });
  }

  const beforeType = resolveResponseType(before, resolve);
  const afterType = resolveResponseType(after, resolve);
  if (beforeType !== afterType) {
    lines.push({ kind: "change", field: "type", from: beforeType, to: afterType });
  }

  if (Boolean(before.isArray) !== Boolean(after.isArray)) {
    lines.push({
      kind: "change",
      field: "array",
      from: translate("history", before.isArray ? "diff.list" : "diff.single"),
      to: translate("history", after.isArray ? "diff.list" : "diff.single"),
    });
  }

  return lines;
}

function diffLineText(line: DiffLine): string {
  if (line.kind === "change") return `${line.field}: ${line.from} → ${line.to}`;
  if (line.kind === "add") return `${line.field}: ${line.to}`;
  return `${line.field}: ${line.from}`;
}

function parameterLine(
  label: string,
  change: { from: unknown; to: unknown },
  resolve: TypeNameResolver,
): EndpointDiffLine | null {
  const beforeId = (change.from as string | null) ?? null;
  const afterId = (change.to as string | null) ?? null;
  if (beforeId === afterId) return null;

  const beforeName = beforeId ? resolve(beforeId) : "";
  const afterName = afterId ? resolve(afterId) : "";

  const kind: EndpointDiffLine["kind"] = !beforeName ? "add" : !afterName ? "remove" : "change";
  const detail =
    kind === "change" ? `${beforeName} → ${afterName}` : kind === "add" ? afterName : beforeName;

  return { kind, text: `${label}: ${detail}`, label: verbLabel(kind, label) };
}

export function toEndpointDiff(diff: FieldDiff | null, resolve: TypeNameResolver): EndpointDiff {
  if (!diff) return { lines: [] };

  const {
    responseDataTypes,
    requestDataType,
    requestDataTypeId,
    bodyDatatypeId,
    formDatatypeId,
    queryParamDatatypeId,
    pathParamDatatypeId,
    headerDatatypeId,
    ...rest
  } = diff;
  const parameterFields = {
    bodyDatatypeId,
    formDatatypeId,
    queryParamDatatypeId,
    pathParamDatatypeId,
    headerDatatypeId,
  };
  const lines: EndpointDiffLine[] = [];

  for (const line of toDiffLines(rest)) {
    lines.push({ kind: line.kind, text: diffLineText(line), label: verbLabel(line.kind, line.field) });
  }

  for (const [field, key] of Object.entries(PARAMETER_FIELD_KEYS)) {
    const label = translate("history", key);
    const change = parameterFields[field as keyof typeof parameterFields];
    if (!change) continue;
    const line = parameterLine(label, change, resolve);
    if (line) lines.push(line);
  }

  if (requestDataTypeId || requestDataType) {
    const beforeRef = (requestDataType?.from as RawDataTypeRef) ?? null;
    const afterRef = (requestDataType?.to as RawDataTypeRef) ?? null;
    const beforeName =
      beforeRef?.name ??
      ((requestDataTypeId?.from as string | null) ? resolve(requestDataTypeId!.from as string) : "");
    const afterName =
      afterRef?.name ??
      ((requestDataTypeId?.to as string | null) ? resolve(requestDataTypeId!.to as string) : "");

    if (beforeName !== afterName) {
      const kind: EndpointDiffLine["kind"] = !beforeName ? "add" : !afterName ? "remove" : "change";
      const requestBody = translate("history", "diff.requestBody");
      const text =
        kind === "change" ? `${beforeName} → ${afterName}` : kind === "add" ? afterName : beforeName;
      lines.push({ kind, text: `${requestBody}: ${text}`, label: verbLabel(kind, requestBody) });
    }
  }

  if (responseDataTypes) {
    const before = Array.isArray(responseDataTypes.from)
      ? (responseDataTypes.from as RawResponseAssociation[])
      : [];
    const after = Array.isArray(responseDataTypes.to)
      ? (responseDataTypes.to as RawResponseAssociation[])
      : [];

    const beforeByKey = new Map(before.map((assoc) => [responseKey(assoc), assoc]));
    const afterByKey = new Map(after.map((assoc) => [responseKey(assoc), assoc]));
    const allKeys = new Set([...beforeByKey.keys(), ...afterByKey.keys()]);

    for (const key of allKeys) {
      const before_ = beforeByKey.get(key);
      const after_ = afterByKey.get(key);

      if (!before_ && after_) {
        lines.push({
          kind: "add",
          text: `${after_.httpStatusCode}: ${responseSignature(after_, resolve)}`,
          label: verbLabel("add", translate("history", "diff.response", { code: after_.httpStatusCode })),
        });
      } else if (before_ && !after_) {
        lines.push({
          kind: "remove",
          text: `${before_.httpStatusCode}: ${responseSignature(before_, resolve)}`,
          label: verbLabel("remove", translate("history", "diff.response", { code: before_.httpStatusCode })),
        });
      } else if (before_ && after_) {
        const changes = diffResponseProps(before_, after_, resolve);
        if (changes.length > 0) {
          const transitions = changes.map((c) => `${c.from} → ${c.to}`).join(", ");
          lines.push({
            kind: "change",
            text: `${after_.httpStatusCode}: ${transitions}`,
            label: verbLabel("change", translate("history", "diff.response", { code: after_.httpStatusCode })),
          });
        }
      }
    }
  }

  return { lines };
}

export function endpointDiffSummary(diff: FieldDiff | null, resolve: TypeNameResolver): string {
  return toEndpointDiff(diff, resolve)
    .lines.map((line) => line.label)
    .join(" · ");
}
