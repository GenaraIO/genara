import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ProjectSpecification } from "@genara-io/model";
import { renderService } from "../src/template/render";
import type { PluginInput } from "../src/template/plugin-input";

export const SERVICE_ID = "svc-session";

/**
 * Project-local temp root for rendered template output. Kept inside the repo
 * (git-ignored) so generated files are easy to inspect and never leak to the OS
 * temp dir. mkdtemp subfolders use the `genara-` prefix, which the coverage
 * config already ignores.
 */
export const TMP_ROOT = join(tmpdir(), "nestjs-service-template-tests");

export interface RenderResult {
  /** The unique mkdtemp directory the template was rendered into. */
  tmp: string;
  /** The rendered root folder (`<tmp>/user-session`). */
  outDir: string;
  /** Generated files relative to `outDir` (posix-style), excluding `.regex`. */
  files: string[];
}

/** Render a spec through the engine into a fresh project-local temp directory. */
export async function render(
  model: ProjectSpecification,
  plugins: PluginInput = {},
): Promise<RenderResult> {
  await mkdir(TMP_ROOT, { recursive: true });
  const tmp = await mkdtemp(join(TMP_ROOT, "genara-"));
  const tree = renderService({ serviceId: SERVICE_ID, model, plugins });
  await tree.writeToDisk(tmp);
  // main() names the root folder after the kebab-cased service name.
  const outDir = join(tmp, "user-session");
  return { tmp, outDir, files: await listFiles(outDir) };
}

/** Remove a render's temp directory. */
export async function cleanup(tmp: string): Promise<void> {
  if (tmp) await rm(tmp, { recursive: true, force: true });
}

async function listFiles(dir: string, prefix = ""): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await listFiles(join(dir, entry.name), rel)));
    else if (!entry.name.endsWith(".regex")) out.push(rel);
  }
  return out;
}

/** A minimal, single-field / single-endpoint service. */
export function buildMinimalModel(): ProjectSpecification {
  const model = {
    name: "Demo Project",
    slug: "demo-project",
    variables: {
      varDbUrl: { id: "varDbUrl", name: "Database Url", description: "Postgres connection string" },
    },
    dataTypes: {
      STRING: { id: "STRING", name: "STRING", isPredefined: true },
      dtBody: { id: "dtBody", name: "Create Session Request", isPredefined: false },
    },
    derivations: {},
    fields: {
      fUser: { id: "fUser", name: "username", parentDataTypeId: "dtBody", dataTypeId: "STRING", isRequired: true },
    },
    services: {
      [SERVICE_ID]: {
        id: SERVICE_ID,
        name: "User Session",
        description: "Handles user sessions",
      },
    },
    events: {},
    endpoints: {
      ep1: {
        id: "ep1",
        name: "Create Session",
        description: "Creates a new session",
        method: "POST",
        path: "/sessions",
        serviceId: SERVICE_ID,
        bodyDatatypeId: "dtBody",
      },
    },
    workflows: {},
    processes: {},
    accessControlAllowList: {},
    variableServiceAssociations: {
      vsa1: { id: "vsa1", serviceId: SERVICE_ID, variableId: "varDbUrl" },
    },
    endpointResponseDataTypeAssociations: {},
  };
  return model as unknown as ProjectSpecification;
}

/**
 * A comprehensive service exercising every component branch: all endpoint
 * parameter locations, predefined/non-predefined fields, array/optional/
 * invalid-identifier field names, and validator hit/miss.
 */
export function buildRichModel(): ProjectSpecification {
  const predefined = (name: string) => ({ id: name, name, isPredefined: true });
  const model = {
    name: "Demo Project",
    slug: "demo-project",
    variables: {
      varDbUrl: { id: "varDbUrl", name: "Database Url", description: "Postgres connection string" },
    },
    dataTypes: {
      STRING: predefined("STRING"),
      INTEGER: predefined("INTEGER"),
      DOUBLE: predefined("DOUBLE"),
      BOOLEAN: predefined("BOOLEAN"),
      UNKNOWN: predefined("UNKNOWN"),
      dtBody: { id: "dtBody", name: "Create Session Request", isPredefined: false },
      dtHeader: { id: "dtHeader", name: "Auth Headers", isPredefined: false },
      dtPath: { id: "dtPath", name: "Session Path Params", isPredefined: false },
      dtQuery: { id: "dtQuery", name: "Session Query", isPredefined: false },
      dtForm: { id: "dtForm", name: "Upload Form", isPredefined: false },
      dtResp: { id: "dtResp", name: "Session Response", isPredefined: false },
    },
    derivations: {},
    fields: {
      fUser: { id: "fUser", name: "username", parentDataTypeId: "dtBody", dataTypeId: "STRING", isRequired: true },
      fScores: { id: "fScores", name: "scores", parentDataTypeId: "dtBody", dataTypeId: "INTEGER", isRequired: false, isArray: true },
      fRatio: { id: "fRatio", name: "ratio", parentDataTypeId: "dtBody", dataTypeId: "DOUBLE", isRequired: true },
      fTrace: { id: "fTrace", name: "x-trace-id", parentDataTypeId: "dtBody", dataTypeId: "BOOLEAN", isRequired: true },
      fMeta: { id: "fMeta", name: "meta", parentDataTypeId: "dtBody", dataTypeId: "UNKNOWN", isRequired: true },
      fNested: { id: "fNested", name: "session", parentDataTypeId: "dtResp", dataTypeId: "dtBody", isRequired: true },
      hCookie: { id: "hCookie", name: "cookie", parentDataTypeId: "dtHeader", dataTypeId: "STRING", isRequired: true },
      pId: { id: "pId", name: "id", parentDataTypeId: "dtPath", dataTypeId: "STRING", isRequired: true },
      qLimit: { id: "qLimit", name: "limit", parentDataTypeId: "dtQuery", dataTypeId: "INTEGER", isRequired: false },
      foFile: { id: "foFile", name: "file", parentDataTypeId: "dtForm", dataTypeId: "STRING", isRequired: true },
    },
    services: {
      [SERVICE_ID]: {
        id: SERVICE_ID,
        name: "User Session",
        description: "Handles user sessions",
      },
    },
    events: {},
    endpoints: {
      ep1: { id: "ep1", name: "Create Session", description: "Creates a new session", method: "POST", path: "/sessions", serviceId: SERVICE_ID, bodyDatatypeId: "dtBody", headerDatatypeId: "dtHeader", pathParamDatatypeId: "dtPath", queryParamDatatypeId: "dtQuery" },
      ep2: { id: "ep2", name: "Upload Avatar", description: "Uploads an avatar", method: "PUT", path: "/sessions/avatar", serviceId: SERVICE_ID, bodyDatatypeId: "dtBody", formDatatypeId: "dtForm" },
    },
    workflows: {},
    processes: {},
    accessControlAllowList: {},
    variableServiceAssociations: {
      vsa1: { id: "vsa1", serviceId: SERVICE_ID, variableId: "varDbUrl" },
    },
    endpointResponseDataTypeAssociations: {
      resp1: { id: "resp1", endpointId: "ep1", dataTypeId: "dtResp", httpStatusCode: 200 },
    },
  };
  return model as unknown as ProjectSpecification;
}
