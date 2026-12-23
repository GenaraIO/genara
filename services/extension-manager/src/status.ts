import { existsSync } from 'node:fs';
import path from 'node:path';
import { backendOf, findProjectRoot, readCredentials, readProjectState, type Credentials } from '../../../packages/core/src/config';
import type { FoundExtension } from '../../../packages/cli-kit/src/discovery';
import { CATALOG } from './catalog';

// `genara status` (also `genara whoami`): who is signed in and which project this folder belongs to, read from the
// files on this machine, without a call to the platform. `genara doctor`: what a command would trip over.

export type Status = {
  login: { email: string | null; apiBase: string; method: 'session' | 'token' } | null;
  project: { folder: string; projectId: string; backend: 'local' | 'cloud' } | null;
};

export function readStatus(cwd = process.cwd(), credentials: Credentials | null = readCredentials()): Status {
  const root = findProjectRoot(cwd);
  const state = root ? readProjectState(root) : null;
  return {
    login: credentials ? { email: credentials.email ?? null, apiBase: credentials.apiBase, method: credentials.pat ? 'token' : 'session' } : null,
    project:
      root && state
        ? { folder: root, projectId: state.projectId, backend: backendOf(state) }
        : null,
  };
}

const formatLogin = (login: Status['login']): string =>
  login ? `signed in${login.email ? ` as ${login.email}` : ''} at ${login.apiBase}${login.method === 'token' ? ' (with a token)' : ''}` : 'not signed in (genara login)';

// A local project needs no login: the project comes first, the platform login last and marked as optional.
const formatLocalLogin = (login: Status['login']): string => `platform: ${login ? formatLogin(login) : 'not signed in (only needed for platform projects)'}`;

export function formatStatus(status: Status): string[] {
  const login = formatLogin(status.login);
  if (!status.project) return [login, 'this folder belongs to no project (genara init, or genara link for one of the platform)'];
  const { folder, projectId, backend } = status.project;
  if (backend === 'local') return [`project ${projectId} in ${folder}`, 'the model lives local, in the database of genara studio', formatLocalLogin(status.login)];
  return [login, `project ${projectId} in ${folder}`, 'the model lives on the platform'];
}

// bun on the PATH or in GENARA_BUN, as the render looks for it to build plugins in a folder.
function findBun(): string | null {
  if (process.versions.bun) return process.execPath;
  const candidates = [process.env.GENARA_BUN, ...(process.env.PATH ?? '').split(path.delimiter).map((dir) => path.join(dir, 'bun'))];
  return candidates.find((candidate): candidate is string => Boolean(candidate) && existsSync(candidate!)) ?? null;
}

export type Check = { check: string; ok: boolean; detail: string; hint?: string };

/** What the commands need, each with whether it is there and what to do when it is not. */
export function runDoctor(extensions: Map<string, FoundExtension>, coreVersion: string, cwd = process.cwd()): Check[] {
  const checks: Check[] = [];
  const major = Number(process.versions.node.split('.')[0]);
  checks.push({ check: 'node', ok: major >= 20, detail: process.versions.node, hint: major >= 20 ? undefined : 'genara needs node 20 or newer.' });
  const bun = findBun();
  checks.push({ check: 'bun', ok: bun !== null, detail: bun ?? 'not found', hint: bun ? undefined : 'Plugins in a folder are built with bun: install it (https://bun.sh) or set GENARA_BUN.' });
  const installed = new Map([...extensions.values()].map((extension) => [extension.package ?? extension.location, extension]));
  for (const entry of CATALOG) {
    const extension = installed.get(entry.package);
    if (!extension) checks.push({ check: entry.name, ok: true, detail: 'not installed', hint: `genara extension install ${entry.name} adds ${entry.words.join(', ')}` });
    else checks.push({ check: entry.name, ok: extension.version === coreVersion, detail: extension.version ?? 'unknown version', hint: extension.version === coreVersion ? undefined : `It differs from genara ${coreVersion}: genara extension upgrade.` });
  }
  const status = readStatus(cwd);
  checks.push({ check: 'login', ok: true, detail: status.project?.backend === 'local' ? formatLocalLogin(status.login) : formatLogin(status.login) });
  if (status.project) {
    const spec = path.join(status.project.folder, '.genara', 'spec.json');
    const cloud = status.project.backend === 'cloud';
    checks.push({ check: 'project', ok: !cloud || status.login !== null, detail: `${status.project.projectId} (${status.project.backend})`, hint: cloud && !status.login ? 'A platform project needs a login: genara login.' : undefined });
    if (cloud) checks.push({ check: 'pulled render', ok: true, detail: existsSync(spec) ? 'there' : 'none yet', hint: existsSync(spec) ? undefined : 'genara pull brings the render of the platform into the folder.' });
  }
  return checks;
}

export const formatDoctor = (checks: Check[]): string[] => {
  const width = Math.max(...checks.map((check) => check.check.length));
  return [
    ...checks.flatMap((check) => [`${check.ok ? 'ok ' : 'no '} ${check.check.padEnd(width)}  ${check.detail}`, ...(check.hint ? [`    ${' '.repeat(width)}  ${check.hint}`] : [])]),
    checks.every((check) => check.ok) ? 'Nothing to fix.' : `${checks.filter((check) => !check.ok).length} to fix.`,
  ];
};
