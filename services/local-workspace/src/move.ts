import { SPEC_SNAPSHOT_PATH } from '@genara-io/engine';
import { DiskStore, readSpecSnapshot, writeSpecSnapshot, type SyncResponse } from '@genara-io/sync';
import { callPlatformProjectApi, fetchSync } from '../../../packages/cli-kit/src/platform';
import { backendOf, findProjectRoot, readProjectState, writeProjectState, type Credentials } from '../../../packages/core/src/config';
import { CliError } from '../../../packages/core/src/errors';
import { readRegistryVersions, readStoredArtifactId, RegistryError } from '../../../packages/core/src/plugins/registry';
import { pickFreeFolder } from '../../../packages/core/src/project-folder';
import { callLocalApi } from './local-api';
import { findLocalProjectId } from './local-project';

/** What the platform takes in one request; past it, it refuses the body unread. */
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

const SHOWN_COUNTS = ['services', 'endpoints', 'dataTypes', 'databases', 'flows', 'variables', 'plugins'] as const;

type Pin = { id: string; version: string; enabled?: boolean };
type NamedVariable = { name?: string; key?: string; kind?: string };
export type Specification = { name: string; slug?: string; plugins?: Pin[]; variables?: Record<string, NamedVariable> } & Record<string, unknown>;
export type MoveRequest = { project: string; slug?: string; organization?: string };
export type MovePlan = { projectId: string; name: string; slug?: string; folder: string; organization?: { id: string; handle: string }; emptyVariables: string[]; specification: Specification };
export type Repinned = { pluginId: string; from: string; to: string };
type Created = { id: string; name: string; slug: string; written: Record<string, number>; skippedPlugins: string[]; repinnedPlugins: Repinned[]; migrationNotes: string[] };
export type MoveResult = Created & { url: string; folder: string; localProjectId: string; pullChanges: boolean };

type RefusedBody = { code?: string; details?: { field?: string; code?: string; message?: string }[] };

// Accepts a UUID in its usual form with dashes, in either case; anything else is a handle.
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function readLocalSpecification(id: string): Promise<Specification> {
  const { buildProjectSpecificationFromDb } = await import('../../../packages/core/src/spec/export');
  // As JSON, like the snapshot a render leaves in the folder: the two are compared.
  return JSON.parse(JSON.stringify(await buildProjectSpecificationFromDb(id))) as Specification;
}

/** The installed plugins in a version the platform cannot install: local ones, and those never published or withdrawn. */
export async function listUnpublished(pins: Pin[], readVersions: typeof readRegistryVersions = readRegistryVersions): Promise<string[]> {
  const missing: string[] = [];
  for (const { id, version } of pins) {
    const versions = await readVersions(id).catch((error: unknown) => {
      if (error instanceof RegistryError && error.status === 404) return [];
      throw error;
    });
    if (!versions.some((entry) => entry.version === version && !entry.yanked)) missing.push(`${id} ${version}`);
  }
  return missing;
}

/** The organization a slug or id names; an id is taken as it is, since a token may not be allowed to list them. */
export async function findOrganization(credentials: Credentials, reference: string, call: typeof callPlatformProjectApi = callPlatformProjectApi): Promise<{ id: string; handle: string }> {
  if (UUID.test(reference)) return { id: reference, handle: reference };
  const answer = await call(credentials, { method: 'GET', segments: ['permission-service', 'organizations', 'mine'] });
  if (answer.status !== 200 || !Array.isArray(answer.body)) throw new CliError('http_error', `your organizations could not be read (${answer.status})`, 'Pass the id of the organization instead of its slug; its settings page shows it.');
  const rows = answer.body as { orgId: string; handle?: string | null }[];
  const found = rows.find((row) => row.handle?.toLowerCase() === reference.toLowerCase());
  if (found) return { id: found.orgId, handle: found.handle! };
  const handles = rows.map((row) => row.handle).filter(Boolean);
  throw new CliError('not_found', `you are in no organization "${reference}"`, handles.length > 0 ? `Yours: ${handles.join(', ')}.` : 'Leave --organization out to own the copy yourself.');
}

/** Everything the move needs, read and checked before anyone is asked and before anything is sent. */
export async function planMove(request: MoveRequest, credentials: Credentials, cwd = process.cwd(), readVersions?: typeof readRegistryVersions): Promise<MovePlan> {
  const projectId = await findLocalProjectId(request.project);
  const specification = await readLocalSpecification(projectId);
  // The folder the user stands in, not the one the database remembers: a person may have moved it.
  const folder = findProjectRoot(cwd);
  const state = folder ? readProjectState(folder) : null;
  if (!folder || state?.projectId !== projectId || backendOf(state) !== 'local') throw new CliError('not_linked', `this is not the folder of the local project ${specification.name}`, 'Run it in the folder whose .genara/project.json names the project.');
  // The files have to be what the model says: what they lack would never be pulled once the platform is the base.
  const rendered = readSpecSnapshot(new DiskStore(folder));
  if (rendered !== undefined && JSON.stringify(rendered) !== JSON.stringify(specification)) throw new CliError('conflict_exists', 'the model has changes that are not in the folder yet', 'Run `genara pull` first, then `genara link` again.');
  if (Buffer.byteLength(JSON.stringify(specification)) > MAX_UPLOAD_BYTES) throw new CliError('usage', 'the project is larger than the 8 MB the platform takes', 'Split it into several projects.');
  const unpublished = await listUnpublished((specification.plugins ?? []).filter((plugin) => plugin.enabled !== false), readVersions);
  if (unpublished.length > 0) throw new CliError('usage', `the platform cannot install ${unpublished.join(', ')}`, 'Publish it with `genara publish`, or install a published version with `genara install`, then pull and move.');
  const organization = request.organization === undefined ? undefined : await findOrganization(credentials, request.organization);
  const emptyVariables = Object.values(specification.variables ?? {}).filter((variable) => variable.kind === 'secret' || variable.kind === 'file').map((variable) => variable.name ?? variable.key ?? '');
  return { projectId, name: specification.name, folder, emptyVariables, specification, ...(request.slug !== undefined ? { slug: request.slug } : {}), ...(organization ? { organization } : {}) };
}

/** What stops the platform from taking the project, in a sentence and the step that helps. */
export function buildMoveError(status: number, body: RefusedBody | null, plan: Pick<MovePlan, 'slug' | 'organization'>): CliError {
  const code = body?.code ?? '';
  const fail = (message: string, hint?: string): CliError => new CliError('http_error', `${message} (${[status, code].filter(Boolean).join(' ')})`, hint, { status });
  if (code === 'ERR_PROJECT_LIMIT_REACHED') return fail('the plan allows no further project', 'Delete a project on the platform, or upgrade the plan there.');
  if (code === 'ERR_PROJECT_SLUG_EXISTS') return fail(`the slug ${plan.slug ?? ''} is taken`, 'Give another one with --slug, or leave it out: the platform then takes the next free one.');
  if (code === 'ERR_ORGANIZATION_PROJECT_FORBIDDEN') return fail(`you may not create projects for ${plan.organization?.handle ?? 'this organization'}`, 'Ask an owner or admin of the organization.');
  if (status === 403) return fail('this login may not create projects', 'A token needs the scope project-service:write; else run `genara login`.');
  if (status === 404) return fail('the platform does not know this call', 'It may be older than this command line. Try again later, or check GENARA_API_BASE.');
  if (status === 413) return fail('the project is larger than the platform takes', 'Split it into several projects.');
  const fields = (body?.details ?? []).map((entry) => [entry.field, entry.message ?? entry.code].filter(Boolean).join(': ')).filter(Boolean);
  if (fields.length > 0) return fail(`the platform refused the specification: ${fields.slice(0, 5).join('; ')}${fields.length > 5 ? ' …' : ''}`, 'Correct it in the local project, then move it again. `genara model schema spec` shows the format.');
  return fail('the platform did not take the project');
}

async function createOnPlatform(credentials: Credentials, plan: MovePlan, call: typeof callPlatformProjectApi): Promise<Created> {
  const body = { name: plan.name, specification: plan.specification, ...(plan.slug !== undefined ? { slug: plan.slug } : {}), ...(plan.organization ? { namespaceId: plan.organization.id } : {}) };
  const answer = await call(credentials, { method: 'POST', segments: ['project-platform', 'import-spec'], body });
  if (answer.status !== 201) throw buildMoveError(answer.status, answer.body as RefusedBody | null, plan);
  const { id, name, slug, written, skippedPlugins, repinnedPlugins, migrationNotes } = answer.body as Created;
  return { id, name, slug, written, skippedPlugins, repinnedPlugins, migrationNotes };
}

/** The specification with each plugin under the id the registry stores it by: the platform finds the base's plugins by nothing else. */
export async function pinStoredIds(specification: Specification, readId: typeof readStoredArtifactId = readStoredArtifactId): Promise<Specification> {
  let text = JSON.stringify(specification);
  for (const { id } of specification.plugins ?? []) text = text.replaceAll(JSON.stringify(id), JSON.stringify(await readId(id)));
  return JSON.parse(text) as Specification;
}

const sortLines = (texts: string[]): string => texts.flatMap((text) => text.split('\n')).sort().join('\n');

/** Whether the platform renders the same lines, at most in another order: the ids there are new, and some lists follow them. */
export const isSameRender = ({ changeSet }: SyncResponse): boolean =>
  changeSet.ops.every((op) => ('path' in op && op.path === SPEC_SNAPSHOT_PATH) || (op.op === 'edit' && sortLines(op.edits.map((edit) => edit.search)) === sortLines(op.edits.map((edit) => edit.replace))));

/**
 * Gives the folder the base its next pull starts from. With the platform's own specification that pull changes nothing;
 * where the platform renders something else, or does not answer, the local one stays, and the pull brings the difference.
 */
async function writeBase(folder: string, projectId: string, credentials: Credentials, specification: Specification, sync: typeof fetchSync): Promise<boolean> {
  const store = new DiskStore(folder);
  if (readSpecSnapshot(store) === undefined) return true;
  const base = await pinStoredIds(specification);
  const answer = await sync(credentials, projectId, base).catch(() => null);
  const isSame = answer !== null && isSameRender(answer);
  writeSpecSnapshot(store, isSame ? answer.spec : base);
  return !isSame;
}

export type MoveCalls = { call?: typeof callPlatformProjectApi; sync?: typeof fetchSync };

/** Creates the project on the platform, links the folder to it, then puts the local one in the trash; until the folder is linked nothing local changes. */
export async function moveProject(credentials: Credentials, plan: MovePlan, { call = callPlatformProjectApi, sync = fetchSync }: MoveCalls = {}): Promise<MoveResult> {
  const created = await createOnPlatform(credentials, plan, call);
  const format = readProjectState(plan.folder)?.format;
  writeProjectState(plan.folder, { projectId: created.id, backend: 'cloud', ...(format !== undefined ? { format } : {}) });
  const pullChanges = await writeBase(plan.folder, created.id, credentials, plan.specification, sync);
  const { saveProjectFolder } = await import('../../../packages/core/src/project-folder-db');
  const trashed = await callLocalApi({ method: 'DELETE', segments: ['project-service', plan.projectId] });
  if (trashed.status !== 200) throw new CliError('error', `${created.name} is on the platform and this folder is linked to it, but the local project could not be put in the trash`, `Delete it with \`genara model projects delete ${plan.projectId}\`.`);
  // Restored from the trash it must not render into the folder of the platform's project.
  await saveProjectFolder(plan.projectId, pickFreeFolder(created.slug));
  return { ...created, url: `${credentials.apiBase.replace(/\/$/, '')}/projects`, folder: plan.folder, localProjectId: plan.projectId, pullChanges };
}

// dataTypes reads "data types": a capital starts a new word.
const spell = (key: string): string => key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);

export function formatMoved(result: MoveResult): string[] {
  const counts = SHOWN_COUNTS.filter((key) => (result.written[key] ?? 0) > 0).map((key) => `${result.written[key]} ${result.written[key] === 1 ? spell(key).slice(0, -1) : spell(key)}`);
  return [
    `Moved ${result.name} to the platform (slug ${result.slug}): ${counts.join(', ') || 'an empty project'}`,
    ...result.skippedPlugins.map((plugin) => `  not installed, the platform does not know it: ${plugin}`),
    ...result.repinnedPlugins.map((plugin) => `  ${plugin.pluginId}: ${plugin.to} instead of ${plugin.from}, which is not published`),
    ...result.migrationNotes.map((note) => `  ${note}`),
    `${result.folder} is linked to it. The local project is in the trash; its history stays with it.`,
    `See it at ${result.url}`,
    result.pullChanges ? 'Next: genara pull brings the code the platform renders' : 'Next: genara pull and genara model now work on the platform',
  ];
}
