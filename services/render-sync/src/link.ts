import { fetchProjects, type ProjectSummary } from '../../../packages/cli-kit/src/platform';
import { requireCredentials, readCredentials, readProjectState, writeProjectState } from '../../../packages/core/src/config';
import { CliError } from '../../../packages/core/src/errors';
import { assertTerminal, promptSelect, type PromptInput, type PromptOutput } from '../../../packages/cli-kit/src/prompt';

export function linkCommand(root: string, projectId: string, serviceIds: string[] = [], project?: ProjectSummary): void {
  // The format commands belong to the folder, not the project: linking anew keeps them.
  const current = readProjectState(root);
  const format = current?.format;
  const services = serviceIds.length > 0 ? { serviceIds } : {};
  // A project lives local or on the platform, never both: the folder of a local project is not given to another.
  if (current?.backend === 'local') {
    throw new CliError('conflict_exists', `${root} holds the local project ${current.projectId}`, 'Link the platform project in a folder of its own, or delete .genara here to give this folder to it.');
  }
  writeProjectState(root, { projectId, backend: 'cloud', ...services, ...(format !== undefined ? { format } : {}) });
  const label = project ? `${project.name || project.slug}${project.slug && project.name ? ` (${project.slug})` : ''}` : projectId;
  console.log(`linked ${root} to project ${label}`);
}

export type LinkRequest = { ref?: string; serviceIds: string[]; list: boolean; color?: boolean };

export type LinkResult = { linked: false; projects: ProjectSummary[] } | { linked: true; projectId: string; slug: string | null; name: string | null; serviceIds: string[] };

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

/**
 * Lists the platform's projects, binds a reference directly, or asks with a picker.
 * Without a terminal and without a reference it never asks.
 */
export async function runLink(root: string, request: LinkRequest, streams: LinkStreams = {}): Promise<LinkResult> {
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
