import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FileStore } from '@genara-io/engine';

/** The folder of a synced project that holds what Genara keeps there: project.json, spec.json, the render copies, the log of the last pull. */
export const STATE_DIR = '.genara';

// A project folder's .genara/ comes with a .gitignore: the render copies are a cache the next sync rebuilds, while
// project.json and spec.json belong in git (they say which project this is and what the files were rendered from).
// What earlier versions wrote: replaced, while a file of the user stays.
const OLD_GITIGNORES = [
  '# Written by genara. render/ is a cache of the unformatted render; genara run rebuilds it.\nrender/\n',
  '# Written by genara. render/ is a cache of the unformatted render, pull.log says what the last pull did.\nrender/\npull.log\n',
];
const STATE_GITIGNORE = '# Written by genara. render/ is a cache of the unformatted render, the logs and diffs say what the last pull did, or would do.\nrender/\n*.log\n*.diff\n';

/** Creates the .genara/ folder of a project folder, with its .gitignore unless someone wrote their own; returns its path. */
export function ensureStateDir(root: string): string {
  const dir = path.join(root, STATE_DIR);
  mkdirSync(dir, { recursive: true });
  const ignore = path.join(dir, '.gitignore');
  if (!existsSync(ignore) || OLD_GITIGNORES.includes(readFileSync(ignore, 'utf8'))) writeFileSync(ignore, STATE_GITIGNORE, 'utf8');
  return dir;
}

const SKIPPED = new Set(['node_modules', '.git', 'dist', 'coverage']);

const isLink = (file: string): boolean => {
  try {
    return lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
};

/** The kernel's FileStore over the linked project directory. */
export class DiskStore implements FileStore {
  private readonly root: string;

  // Normalized, not verbatim: resolve() compares against path.resolve output, so a root with
  // forward slashes on Windows would make every access look like an escape from the store.
  constructor(root: string) {
    this.root = path.resolve(root);
    mkdirSync(this.root, { recursive: true });
  }

  private resolve(relative: string): string {
    const target = path.resolve(this.root, relative);
    if (target !== this.root && !target.startsWith(this.root + path.sep)) {
      throw new Error(`path escapes the project: ${relative}`);
    }
    this.refuseSymlink(target, relative);
    return target;
  }

  // The check above is lexical. A symlink inside the project (a cloned repository may hold any) would carry a read or a write past it:
  // the nearest part of the path that exists must resolve inside the project. A link that stays inside is as harmless as the file.
  private refuseSymlink(target: string, relative: string): void {
    let probe = target;
    while (!existsSync(probe) && !isLink(probe)) probe = path.dirname(probe);
    // A link whose target is missing cannot be followed to see where it ends.
    if (!existsSync(probe)) throw new Error(`path leaves the project through a symbolic link: ${relative}`);
    const real = realpathSync(probe);
    const realRoot = realpathSync(this.root);
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
      throw new Error(`path leaves the project through a symbolic link: ${relative}`);
    }
  }

  read(relative: string): string | null {
    const target = this.resolve(relative);
    return existsSync(target) ? readFileSync(target, 'utf8') : null;
  }

  write(relative: string, content: string): void {
    const target = this.resolve(relative);
    // The spec snapshot and the render copies: .genara/ gets its .gitignore on the first write.
    if (relative.split(/[\\/]/)[0] === STATE_DIR) ensureStateDir(this.root);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content, 'utf8');
  }

  // Folders the removal leaves empty go too, up to the project root; a folder with anything left in it stays.
  remove(relative: string): void {
    const target = this.resolve(relative);
    rmSync(target, { force: true });
    let folder = path.dirname(target);
    while (folder.startsWith(this.root + path.sep) && existsSync(folder) && readdirSync(folder).length === 0) {
      rmdirSync(folder);
      folder = path.dirname(folder);
    }
  }

  list(): string[] {
    const files: string[] = [];
    const pending = [''];
    while (pending.length > 0) {
      const current = pending.pop()!;
      for (const entry of readdirSync(path.join(this.root, current), { withFileTypes: true })) {
        // A link is never followed and never listed: what it points at is not part of the project.
        if (SKIPPED.has(entry.name) || entry.isSymbolicLink()) continue;
        const relative = current ? `${current}/${entry.name}` : entry.name;
        if (entry.isDirectory()) pending.push(relative);
        else files.push(relative);
      }
    }
    return files.sort();
  }
}
