import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { CliError } from './errors';

export const STATE_DIR = '.genara';

// A project folder's .genara/ comes with a .gitignore: the render copies are a cache the next sync rebuilds, while
// project.json and spec.json belong in git (they say which project this is and what the files were rendered from).
const STATE_GITIGNORE = '# Written by genara. render/ is a cache of the unformatted render; genara run rebuilds it.\nrender/\n';

/** Creates the .genara/ folder of a project folder, with its .gitignore unless one is there; returns its path. */
export function ensureStateDir(root: string): string {
  const dir = path.join(root, STATE_DIR);
  mkdirSync(dir, { recursive: true });
  const ignore = path.join(dir, '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, STATE_GITIGNORE, 'utf8');
  return dir;
}

// The same override mcp-server reads (src/config.ts). It consumes the file this CLI writes.
// If one pointed at another path and not the other, the two would silently split apart.
// Read per call, so a test or a wrapper can point it elsewhere after import.
const getCredentialsFile = (): string =>
  process.env.GENARA_CREDENTIALS_FILE ?? path.join(process.env.GENARA_HOME ?? path.join(homedir(), STATE_DIR), 'credentials.json');

// Exactly one of sessionId/pat is set. A PAT needs no exchange step (auth seam, Genara digital twin).
// The raw token travels as `authorization: Bearer <pat>` on every request.
// token-service mints a fresh JWT from it per call, the same as it does from the session cookie.
export type Credentials = {
  apiBase: string;
  sessionId?: string;
  pat?: string;
  userId?: string;
  email?: string;
};

/** Where the model of a project folder lives: the local database (genara init) or the platform (genara link). */
export type Backend = 'local' | 'cloud';
export const BACKENDS: readonly Backend[] = ['local', 'cloud'];

/**
 * The project of a folder, .genara/project.json: written by `genara init` (backend local) and `genara link` (backend
 * cloud), read by every command run in the folder or below it. A local project that `genara link` binds to a platform
 * project keeps its backend and names the platform project in cloud. A file without backend predates it: written by
 * link, so it is read as cloud.
 */
export type ProjectState = {
  projectId: string;
  backend?: Backend;
  /** The platform project a local one is linked to, for genara run and genara push. */
  cloud?: { projectId: string };
  serviceIds?: string[];
  /** Read and checked by formatter.ts; kept as written. */
  format?: unknown;
};

export const backendOf = (state: ProjectState): Backend => state.backend ?? 'cloud';

/** The platform project of a folder: its own on the platform, else the one its local project is linked to. */
export const platformProjectOf = (state: ProjectState): string | undefined => (backendOf(state) === 'cloud' ? state.projectId : state.cloud?.projectId);

const readJson = <T>(file: string): T | null => {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
};

// GENARA_PAT is the CI path. A runner has no home to log in from.
// The variable wins, so a stale file on a shared runner cannot shadow it.
export const readCredentials = (): Credentials | null => {
  const pat = process.env.GENARA_PAT?.trim();
  if (pat) return { apiBase: process.env.GENARA_API_BASE ?? 'https://app.genara.io', pat };
  return readJson<Credentials>(getCredentialsFile());
};

export function writeCredentials(credentials: Credentials): void {
  mkdirSync(path.dirname(getCredentialsFile()), { recursive: true });
  writeFileSync(getCredentialsFile(), `${JSON.stringify(credentials, null, 2)}\n`, 'utf8');
  // The session id is a bearer credential for seven days. Effective on POSIX only: Windows maps
  // chmod to the read-only flag alone, so the file stays 0666 there (measured 2026-09-02) and
  // leans on the profile ACL instead. Kept because the container and macOS cases are POSIX.
  chmodSync(getCredentialsFile(), 0o600);
}

export const requireCredentials = (): Credentials => {
  const credentials = readCredentials();
  if (!credentials) throw new CliError('not_logged_in', 'not logged in', 'Run `genara login`, or set GENARA_PAT to a personal access token.');
  return credentials;
};

/** Removes the stored credentials; false when there were none. */
export function deleteCredentials(): boolean {
  if (!existsSync(/*turbopackIgnore: true*/ getCredentialsFile())) return false;
  rmSync(/*turbopackIgnore: true*/ getCredentialsFile());
  return true;
}

const projectFile = (root: string): string => path.join(root, STATE_DIR, 'project.json');

export const readProjectState = (root: string): ProjectState | null =>
  readJson<ProjectState>(projectFile(root));

/** The project folder that holds `from`: the nearest folder upwards with .genara/project.json, as git finds .git. */
export function findProjectRoot(from: string): string | null {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    if (existsSync(projectFile(dir))) return dir;
    if (path.dirname(dir) === dir) return null;
  }
}

export function writeProjectState(root: string, state: ProjectState): void {
  ensureStateDir(root);
  writeFileSync(projectFile(root), `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

/**
 * Links a folder to the local project rendered into it, so the CLI knows it there (genara model, genara render): a
 * folder without .genara/project.json gets one with backend local, a pointer of that project without a backend (written
 * before there were backends) gets backend local. A pointer that names a backend or another project stays as it is.
 */
export function linkFolderToLocalProject(root: string, projectId: string): void {
  const state = readProjectState(root);
  if (!state) return writeProjectState(root, { projectId, backend: 'local' });
  if (state.projectId === projectId && state.backend === undefined) writeProjectState(root, { ...state, backend: 'local' });
}

export const requireProjectState = (root: string): ProjectState => {
  const state = readProjectState(root);
  if (!state) throw new CliError('not_linked', `${root} is not linked to a project`, 'Run `genara link` to pick a project, or `genara link <slug|id>`.');
  return state;
};

/** The platform project of a folder, for the commands that pull from the platform; a local project must be linked. */
export function requirePlatformProject(root: string): ProjectState & { platformProjectId: string } {
  const state = requireProjectState(root);
  const platformProjectId = platformProjectOf(state);
  if (!platformProjectId) throw new CliError('not_linked', `${root} holds a local project that is not linked to a platform project`, 'Run `genara link` to bind it to one; `genara push` then puts the model there.');
  return { ...state, platformProjectId };
}
