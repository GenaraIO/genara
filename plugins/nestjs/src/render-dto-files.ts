import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PluginContext } from '@genara-io/plugin-sdk';
import type { PluginInput } from './template/plugin-input.js';
import { renderDtos } from './template/render-dtos.js';

type RenderedFile = { path: string; content: string };

function collectFiles(root: string): RenderedFile[] {
  const files: RenderedFile[] = [];
  const pending: string[] = [''];
  while (pending.length > 0) {
    const current = pending.pop()!;
    for (const entry of readdirSync(join(root, current), { withFileTypes: true })) {
      const relative = current ? `${current}/${entry.name}` : entry.name;
      if (entry.isDirectory()) pending.push(relative);
      else if (!entry.name.endsWith('.regex')) files.push({ path: relative, content: readFileSync(join(root, relative), 'utf8') });
    }
  }
  return files.sort((left, right) => left.path.localeCompare(right.path));
}

/** The files of the data types one service uses and of those in `more`, by their path in the app: src/dto/*.dto.ts and, for a schema, src/pipes. */
export async function renderDtoFiles(ctx: PluginContext, serviceId: string, plugins: PluginInput, more: string[] = []): Promise<RenderedFile[]> {
  // The frozen template types its model against spec 13.x (kind masked); it reads no `kind` of ours.
  const model = ctx.specData as unknown as Parameters<typeof renderDtos>[0]['model'];
  const scratch = mkdtempSync(join(tmpdir(), 'nestjs-dtos-'));
  try {
    await renderDtos({ serviceId, model, plugins, more }).writeToDisk(scratch);
    const [folder] = readdirSync(scratch);
    return folder === undefined ? [] : collectFiles(join(scratch, folder));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
