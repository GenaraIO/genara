import { fetchProjects, type ProjectSummary } from '../../../packages/cli-kit/src/platform';
import { backendOf, findProjectRoot, requireCredentials, readCredentials, readProjectState, writeProjectState } from '../../../packages/core/src/config';
import { askYesNo } from '../../../packages/cli-kit/src/flags';
import { runStudioJson } from '../../../packages/cli-kit/src/studio-link';
import { CliError } from '../../../packages/core/src/errors';
import { assertTerminal, promptSelect, type PromptInput, type PromptOutput } from '../../../packages/cli-kit/src/prompt';

export function linkCommand(root: string, projectId: string, serviceIds: string[] = [], project?: ProjectSummary): void {
  // The format commands belong to the folder, not the project: linking anew keeps them.
  const current = readProjectState(root);
  const format = current?.format;
  const services = serviceIds.length > 0 ? { serviceIds } : {};
  // A project lives local or on the platform, never both: the folder of a local project is not given to another.
  if (current?.backend === 'local') {
    throw new CliError('conflict_exists', `${root} holds the local project ${current.projectId}`, 'Link the platform project in a folder of its own, or move this one to the platform with `genara link --move`.');
  }
  writeProjectState(root, { projectId, backend: 'cloud', ...services, ...(format !== undefined ? { format } : {}) });
  const label = project ? `${project.name || project.slug}${project.slug && project.name ? ` (${project.slug})` : ''}` : projectId;
  console.log(`linked ${root} to project ${label}`);
}

export type LinkRequest = { ref?: string; serviceIds: string[]; list: boolean; color?: boolean; move?: boolean; slug?: string; organization?: string; silent?: boolean };

export type LinkResult = { linked: false; projects: ProjectSummary[] } | { linked: true; projectId: string; slug: string | null; name: string | null; serviceIds: string[]; moved?: MovedProject };

/** A project that moved, as `genara studio move-project --json` answers it. */
export type MovedProject = { id: string; name: string; slug: string; url: string; localProjectId: string; pullChanges: boolean; written: Record<string, number>; skippedPlugins: string[]; migrationNotes: string[] };

type StudioJson = <T>(words: string[]) => Promise<{ code: number; answer: T | null }>;

/** How the move reaches the local project and asks; a test passes its own. */
export type MoveDeps = { studio?: StudioJson; ask?: (question: string) => Promise<boolean> };

export type LinkStreams = { input?: PromptInput; output?: PromptOutput };

/** The project whose id equals the reference, else the one whose slug does (ignoring case). */
export const findProject = (projects: ProjectSummary[], ref: string): ProjectSummary | undefined =>
  projects.find((project) => project.id === ref) ?? projects.find((project) => project.slug !== '' && project.slug.toLowerCase() === ref.toLowerCase());

/** One aligned line per project: slug, name (blank when it repeats the slug), id. */
export function formatProjectLines(projects: ProjectSummary[]): string[] {
  const shownName = (project: ProjectSummary): string => (project.name === project.slug ? '' : project.name);
  const slugWidth = Math.max(0, ...projects.map((project) => project.slug.length));
  const nameWidth = Math.max(0, ...projects.map((project) => shownName(project).length));
  const columns = (project: ProjectSummary): string[] => (nameWidth === 0 ? [project.slug.padEnd(slugWidth)] : [project.slug.padEnd(slugWidth), shownName(project).padEnd(nameWidth)]);
  return projects.map((project) => [...columns(project), project.id].join('  ').trimEnd());
}

async function pickProject(projects: ProjectSummary[], streams: LinkStreams, color: boolean): Promise<ProjectSummary> {
  if (projects.length === 0) throw new CliError('not_found', 'the platform lists no project for this account', 'Create one on the platform, then run `genara link` again.');
  const picked = await promptSelect({
    message: 'Project to link:',
    items: projects.map((project) => ({ label: project.slug || project.id, hint: project.name, value: project })),
    color,
    ...streams,
  });
  if (!picked) throw new CliError('cancelled', 'no project chosen');
  return picked;
}

async function askStudio<T>(words: string[], studio: StudioJson): Promise<T> {
  const { code, answer } = await studio<T>(words);
  if (!answer) throw new CliError('error', `local-workspace gave no answer (exit code ${code})`, '`genara doctor` checks the installation.');
  return answer;
}

/**
 * Moves the local project of a folder to the platform: a new project there, the folder linked to it, the local one in
 * the trash. Without --move it shows what will happen and asks.
 */
async function moveLocalProject(projectId: string, request: LinkRequest, { studio = (words) => runStudioJson(words), ask = (question) => askYesNo(question, true) }: MoveDeps): Promise<LinkResult> {
  requireCredentials();
  const words = ['move-project', '--project', projectId, ...(request.slug === undefined ? [] : ['--slug', request.slug]), ...(request.organization === undefined ? [] : ['--organization', request.organization])];
  if (!request.move) {
    const plan = await askStudio<{ lines: string[] }>([...words, '--plan'], studio);
    console.log(['This folder holds a local project. It can move to the platform:', '', ...plan.lines, ''].join('\n'));
    if (!(await ask('Move it? [Y/n] '))) throw new CliError('cancelled', 'nothing moved', 'To render another project of the platform, link it in a folder of its own.');
  }
  const { lines, ...moved } = await askStudio<MovedProject & { lines: string[] }>(words, studio);
  if (!request.silent) for (const line of lines) console.log(line);
  return { linked: true, projectId: moved.id, slug: moved.slug, name: moved.name, serviceIds: [], moved };
}

/** The local project `link` is asked to move: with --move that of this folder or one above, else that of this very folder. */
function findLocalProject(root: string, request: LinkRequest): string | undefined {
  const folder = request.move ? findProjectRoot(root) : root;
  const state = folder ? readProjectState(folder) : null;
  return state && backendOf(state) === 'local' ? state.projectId : undefined;
}

/**
 * Lists the platform's projects, binds a reference directly, or asks with a picker.
 * Without a terminal and without a reference it never asks. In the folder of a local project it moves that one.
 */
export async function runLink(root: string, request: LinkRequest, streams: LinkStreams = {}, deps: MoveDeps = {}): Promise<LinkResult> {
  if (request.move && (request.ref !== undefined || request.list)) throw new CliError('usage', '--move takes the local project of this folder, no other and no list', 'Run `genara link --move` in the folder of the local project.');
  const local = request.ref === undefined && !request.list ? findLocalProject(root, request) : undefined;
  if (request.move && local === undefined) throw new CliError('not_linked', 'this folder holds no local project', '`genara link <slug|id>` links it to a project of the platform.');
  if (local !== undefined) {
    if (!request.move) assertTerminal('This folder holds a local project. Move it to the platform with `genara link --move`.', streams.input, streams.output);
    return moveLocalProject(local, request, deps);
  }
  if (request.slug !== undefined || request.organization !== undefined) throw new CliError('usage', '--slug and --organization belong to a move', 'Add --move in the folder of a local project.');
  const needsList = (): Promise<ProjectSummary[]> => fetchProjects(requireCredentials());
  if (request.list) return { linked: false, projects: await needsList() };

  let project: ProjectSummary | undefined;
  let projectId = request.ref;
  if (projectId === undefined) {
    // The login comes first: a script without one learns that, not that it lacks a terminal.
    const credentials = requireCredentials();
    assertTerminal('Pass a project: `genara link <slug|id>`, or list them with `genara link --list`.', streams.input, streams.output);
    project = await pickProject(await fetchProjects(credentials), streams, request.color ?? false);
    projectId = project.id;
  } else if (readCredentials()) {
    project = findProject(await needsList(), projectId);
    if (!project) throw new CliError('not_found', `no project "${projectId}" on the platform for this account`, 'List the projects with `genara link --list`.');
    projectId = project.id;
  }
  linkCommand(root, projectId, request.serviceIds, project);
  return { linked: true, projectId, slug: project?.slug ?? null, name: project?.name ?? null, serviceIds: request.serviceIds };
}
