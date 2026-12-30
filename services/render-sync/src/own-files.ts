import { spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DiskStore, REJECT_SUFFIX, STATE_DIR } from '@genara-io/sync';

/** The files git would keep, or null where it cannot say: not installed, or no repository. */
function listWithGit(root: string, args: string[]): string[] | null {
  const result = spawnSync('git', [...args, 'ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return result.status === 0 ? result.stdout.split('\0').filter(Boolean) : null;
}

/** The same without a repository: an empty one beside the folder reads the .gitignore files in it. */
function listWithEmptyRepository(root: string): string[] | null {
  const folder = mkdtempSync(path.join(tmpdir(), 'genara-diff-'));
  try {
    if (spawnSync('git', ['init', '--quiet', '--bare', folder]).status !== 0) return null;
    return listWithGit(root, [`--git-dir=${folder}`, `--work-tree=${root}`]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// Installed packages and git's own folder, also where no .gitignore names them.
const NOT_OURS = /(?:^|\/)(?:node_modules|\.git)\//;

const isFile = (file: string): boolean => lstatSync(file, { throwIfNoEntry: false })?.isFile() === true;

/** The files of the folder a person or Genara wrote, without what .gitignore leaves out and what Genara keeps in .genara/. */
export function listProjectFiles(root: string): string[] {
  const known = listWithGit(root, []);
  // Nothing: the folder lies in a repository that ignores it as a whole.
  const files = known?.length ? known : (listWithEmptyRepository(root) ?? new DiskStore(root).list());
  return [...new Set(files)].filter((file) => !file.startsWith(`${STATE_DIR}/`) && !file.endsWith(REJECT_SUFFIX) && !NOT_OURS.test(file) && isFile(path.join(root, file))).sort();
}
