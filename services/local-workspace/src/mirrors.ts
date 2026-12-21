import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getGenaraHome } from '../../../packages/core/src/home';

// Which specification the local copy of a platform project was taken from: its sha256, one file per project under
// GENARA_HOME, so a project folder carries nothing of it.
const mirrorFile = (projectId: string): string => path.join(getGenaraHome(), 'mirrors', `${projectId}.json`);

export function readMirror(projectId: string): string | null {
  const file = mirrorFile(projectId);
  if (!existsSync(file)) return null;
  try {
    return (JSON.parse(readFileSync(file, 'utf8')) as { specSha?: string }).specSha ?? null;
  } catch {
    return null;
  }
}

export function writeMirror(projectId: string, specSha: string): void {
  mkdirSync(path.dirname(mirrorFile(projectId)), { recursive: true });
  writeFileSync(mirrorFile(projectId), `${JSON.stringify({ specSha, takenAt: new Date().toISOString() }, null, 2)}\n`);
}
