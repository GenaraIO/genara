import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { STATE_DIR } from './config';
import { CliError } from './errors';

// Where a local project's files live, for every way one is made: genara init, the web app, an imported specification.
// One set of rules, so the command line and the web app cannot differ; only the default place is theirs to choose
// (the folder where the user stands, or <projects root>/<slug>).

/** The folder the web app puts a new project in unless the person names one: GENARA_PROJECTS_DIR, else ~/Genara. */
export const projectsRoot = (): string => process.env.GENARA_PROJECTS_DIR ?? path.join(homedir(), 'Genara');

/**
 * The default folder of a new project in the web app: <projects root>/<slug>, or <slug>-2, -3 … when a project lives
 * there already (one in the trash keeps its folder). A folder the person names is never moved like this.
 */
export function pickFreeFolder(slug: string, root = projectsRoot()): string {
  let candidate = path.join(root, slug);
  for (let counter = 2; readFolderProject(candidate) !== null; counter += 1) candidate = path.join(root, `${slug}-${counter}`);
  return candidate;
}

/** A folder refused for a project: with the code the API answers and the field it belongs to. */
export class ProjectFolderError extends CliError {
  constructor(
    readonly apiCode: 'ERR_PROJECT_FOLDER_NOT_ABSOLUTE' | 'ERR_PROJECT_FOLDER_IN_USE',
    message: string,
    hint: string,
    readonly folder: string,
  ) {
    super(apiCode === 'ERR_PROJECT_FOLDER_IN_USE' ? 'conflict' : 'usage', message, hint);
  }
}

/**
 * The absolute folder a person named: `~` stands for the home, a relative path is relative to `base` (the folder
 * where the user stands). Without a base, as in the web app whose server's working directory means nothing to the
 * person, a relative path is refused.
 */
export function resolveProjectFolder(input: string, base?: string): string {
  const wanted = input.trim();
  const expanded = wanted === '~' ? homedir() : wanted.startsWith('~/') ? path.join(homedir(), wanted.slice(2)) : wanted;
  if (path.isAbsolute(expanded)) return path.normalize(expanded);
  if (base === undefined) throw new ProjectFolderError('ERR_PROJECT_FOLDER_NOT_ABSOLUTE', `${input} is no whole path`, 'Give the whole path of the folder, such as ~/work/shop.', input);
  return path.resolve(base, expanded);
}

/** The id of the project a folder belongs to (its .genara/project.json), or null. */
export function readFolderProject(folder: string): string | null {
  try {
    const state = JSON.parse(readFileSync(path.join(folder, STATE_DIR, 'project.json'), 'utf8')) as { projectId?: unknown };
    return typeof state.projectId === 'string' ? state.projectId : null;
  } catch {
    return null;
  }
}

/**
 * Refuses a folder that belongs to another project. Two projects in one folder would render over each other, and the
 * folder's .genara/spec.json would make the new one's first render delete what the old one wrote. The same project
 * (an import that keeps its id) may take its own folder again.
 */
export function assertFolderFree(folder: string, projectId?: string): void {
  const owner = readFolderProject(folder);
  if (owner === null || owner === projectId) return;
  throw new ProjectFolderError(
    'ERR_PROJECT_FOLDER_IN_USE',
    `${folder} belongs to project ${owner} already`,
    'Choose a new or empty folder. To give this folder to a new project, delete its .genara folder first.',
    folder,
  );
}
