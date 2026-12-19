import type { ZodType } from "zod";
import type { FieldConstraints } from "@genara-io/model";
import {
  attachRuleSetFieldsSchema,
  createRuleSetSchema,
  updateRuleSetSchema,
  type RuleSetResponse,
  type RuleSetUsage,
} from "@core/schemas/rule-set";
import type { MockRuleSet } from "@/mock/data/rule-sets";
import { findProject, nextId, now, state, type MockField } from "./store";
import type { MockRequest, MockResponse } from "./handle";

type FieldRef = { field: MockField; usage: RuleSetUsage; type: string };

const fail = (status: number, code: string): MockResponse => ({
  status,
  body: { statusCode: status, code },
});

// Same `details[]` shape as the backend's ZodValidationPipe.
function rejectInvalid(schema: ZodType, body: unknown): MockResponse | null {
  const result = schema.safeParse(body);
  if (result.success) return null;
  return {
    status: 400,
    body: {
      statusCode: 400,
      code: "ERR_VALIDATION",
      details: result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        code: issue.message,
      })),
    },
  };
}

const isSameType = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Field ids are derived, since mock data types store their fields by name only. */
export const buildMockFieldId = (dataTypeId: string, fieldName: string) =>
  `${dataTypeId}-f-${fieldName}`;

function collectFields(slug: string): FieldRef[] {
  return (state.dataTypes[slug] ?? []).flatMap((dataType) =>
    dataType.fields.map((each) => {
      const field = each as MockField;
      return {
        field,
        type: field.type,
        usage: {
          fieldId: buildMockFieldId(dataType.id, field.name),
          fieldName: field.name,
          dataTypeId: dataType.id,
          dataTypeName: dataType.name,
        },
      };
    }),
  );
}

function buildResponse(slug: string, set: MockRuleSet): RuleSetResponse {
  const usedBy = collectFields(slug)
    .filter(({ field }) => field.ruleSetId === set.id)
    .map(({ usage }) => usage)
    .sort(
      (a, b) =>
        a.dataTypeName.localeCompare(b.dataTypeName) || a.fieldName.localeCompare(b.fieldName),
    );
  return { ...set, usedBy };
}

const isNameTaken = (sets: MockRuleSet[], name: string, ownId?: string) =>
  sets.some((set) => set.id !== ownId && set.name.toLowerCase() === name.trim().toLowerCase());

const normalizeNames = (names: unknown): string[] =>
  Array.isArray(names) ? [...new Set(names.map((name) => String(name).trim().toLowerCase()))] : [];

function createSet(slug: string, sets: MockRuleSet[], body: Record<string, unknown>): MockResponse {
  const invalid = rejectInvalid(createRuleSetSchema, body);
  if (invalid) return invalid;
  if (isNameTaken(sets, String(body.name))) return fail(409, "ERR_RULE_SET_NAME_TAKEN");
  const set: MockRuleSet = {
    id: nextId("rs"),
    projectId: findProject(slug)?.id ?? slug,
    name: String(body.name).trim(),
    fieldType: String(body.fieldType),
    description: typeof body.description === "string" && body.description ? body.description : null,
    constraints: body.constraints as FieldConstraints,
    suggestFor: normalizeNames(body.suggestFor),
    createdAt: now(),
    updatedAt: now(),
  };
  sets.push(set);
  return { status: 201, body: buildResponse(slug, set) };
}

function updateSet(
  slug: string,
  sets: MockRuleSet[],
  set: MockRuleSet,
  body: Record<string, unknown>,
): MockResponse {
  const invalid = rejectInvalid(updateRuleSetSchema, body);
  if (invalid) return invalid;
  if (typeof body.name === "string" && isNameTaken(sets, body.name, set.id))
    return fail(409, "ERR_RULE_SET_NAME_TAKEN");
  const typeChanges =
    typeof body.fieldType === "string" && !isSameType(body.fieldType, set.fieldType);
  if (typeChanges && buildResponse(slug, set).usedBy.length > 0)
    return fail(409, "ERR_RULE_SET_IN_USE");
  if (typeof body.name === "string") set.name = body.name.trim();
  if (typeof body.fieldType === "string") set.fieldType = body.fieldType;
  if ("description" in body)
    set.description =
      typeof body.description === "string" && body.description ? body.description : null;
  if (body.constraints) set.constraints = body.constraints as FieldConstraints;
  if (Array.isArray(body.suggestFor)) set.suggestFor = normalizeNames(body.suggestFor);
  set.updatedAt = now();
  return { status: 200, body: buildResponse(slug, set) };
}

// Fields keep the set's rules as their own, their own keyword winning, like project-service does.
function deleteSet(slug: string, sets: MockRuleSet[], set: MockRuleSet): MockResponse {
  for (const { field } of collectFields(slug).filter((each) => each.field.ruleSetId === set.id)) {
    field.constraints = { ...set.constraints, ...field.constraints };
    field.ruleSetId = null;
  }
  sets.splice(sets.indexOf(set), 1);
  return { status: 204 };
}

function attachFields(slug: string, set: MockRuleSet, body: Record<string, unknown>): MockResponse {
  const invalid = rejectInvalid(attachRuleSetFieldsSchema, body);
  if (invalid) return invalid;
  const byId = new Map(collectFields(slug).map((ref) => [ref.usage.fieldId, ref]));
  const picked = (body.fieldIds as string[]).map((id) => byId.get(id));
  if (picked.some((ref) => ref === undefined)) return fail(400, "ERR_RULE_SET_FIELDS_INVALID");
  if (picked.some((ref) => !isSameType(ref!.type, set.fieldType)))
    return fail(400, "ERR_RULE_SET_TYPE_MISMATCH");
  for (const ref of picked) ref!.field.ruleSetId = set.id;
  return { status: 200, body: buildResponse(slug, set) };
}

function detachField(slug: string, set: MockRuleSet, fieldId: string): MockResponse {
  const ref = collectFields(slug).find((each) => each.usage.fieldId === fieldId);
  if (!ref || ref.field.ruleSetId !== set.id) return fail(404, "ERR_NOT_FOUND");
  ref.field.ruleSetId = null;
  return { status: 200, body: buildResponse(slug, set) };
}

function handleOneSet(
  { method, body }: MockRequest,
  slug: string,
  sets: MockRuleSet[],
  set: MockRuleSet,
  rest: string[],
): MockResponse {
  const [, sub, fieldId] = rest;
  if (sub === "fields" && fieldId && method === "DELETE") return detachField(slug, set, fieldId);
  if (sub === "fields" && !fieldId && method === "POST") return attachFields(slug, set, body);
  if (sub === "can-delete" && method === "GET") {
    const followers = buildResponse(slug, set).usedBy.map((usage) => ({ id: usage.fieldId, label: `${usage.dataTypeName}.${usage.fieldName}` }));
    const kept = followers.length > 0 ? [{ type: "field", label: "Fields that follow it, with their rules kept", items: followers }] : [];
    return { status: 200, body: { canDelete: true, references: [], ...(kept.length > 0 ? { kept } : {}) } };
  }
  if (sub) return fail(404, "ERR_MOCK_ROUTE_UNKNOWN");
  if (method === "GET") return { status: 200, body: buildResponse(slug, set) };
  if (method === "PATCH") return updateSet(slug, sets, set, body);
  if (method === "DELETE") return deleteSet(slug, sets, set);
  return fail(404, "ERR_MOCK_ROUTE_UNKNOWN");
}

export function handleMockRuleSets(
  request: MockRequest,
  slug: string,
  rest: string[],
): MockResponse {
  const sets = (state.ruleSets[slug] ??= []);
  const [id] = rest;
  if (!id) {
    if (request.method === "GET") {
      const sorted = [...sets].sort((a, b) => a.name.localeCompare(b.name));
      return { status: 200, body: sorted.map((set) => buildResponse(slug, set)) };
    }
    if (request.method === "POST") return createSet(slug, sets, request.body);
    return fail(404, "ERR_MOCK_ROUTE_UNKNOWN");
  }
  const set = sets.find((each) => each.id === id);
  if (!set) return fail(404, "ERR_RULE_SET_NOT_FOUND");
  return handleOneSet(request, slug, sets, set, rest);
}
