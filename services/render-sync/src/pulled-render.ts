import { DiskStore, readSpecSnapshot, type SyncResponse } from '@genara-io/sync';
import { SPEC_SNAPSHOT_PATH } from '@genara-io/engine';
import { fetchSync } from '../../../packages/cli-kit/src/platform';
import { buildRenderError } from '../../../packages/cli-kit/src/render-output';
import { runStudioJson } from '../../../packages/cli-kit/src/studio-link';
import { backendOf, requireCredentials, requirePlatformProject, requireProjectState } from '../../../packages/core/src/config';
import { CliError } from '../../../packages/core/src/errors';

/** The files as the last pull rendered them, unformatted, by path. */
export type PulledRender = Map<string, string>;

/** The render of the last pull from two answers: the files of the model as it is now, and the edits that lead there with what they started from. */
export function rewindRender(now: SyncResponse, step: SyncResponse): PulledRender {
  const files: PulledRender = new Map(now.changeSet.ops.flatMap((op) => (op.op === 'create' ? [[op.path, op.content] as const] : [])));
  for (const op of step.changeSet.ops) files.delete(op.op === 'rename' ? op.to : op.path);
  for (const [file, content] of Object.entries(step.previous ?? {})) files.set(file, content);
  files.delete(SPEC_SNAPSHOT_PATH);
  return files;
}

async function fetchPulled(root: string, spec: unknown): Promise<PulledRender> {
  const credentials = requireCredentials();
  const { platformProjectId, serviceIds } = requirePlatformProject(root);
  const [now, step] = await Promise.all([undefined, spec].map((previous) => fetchSync(credentials, platformProjectId, previous, serviceIds)));
  return rewindRender(now!, step!);
}

type RenderedAnswer = { rendered?: Record<string, string>; errors?: string[] };

async function renderPulled(projectId: string): Promise<PulledRender> {
  const { answer } = await runStudioJson<RenderedAnswer>(['render-project', '--project', projectId, '--rendered']);
  if (answer?.rendered) return new Map(Object.entries(answer.rendered));
  if (answer?.errors?.length) throw buildRenderError({ errors: answer.errors, conflicts: [] });
  throw new CliError('render_failed', 'local-workspace could not render what the last pull wrote', '`genara doctor` checks the installation.');
}

/** What the last pull rendered, made again from its specification: the platform for a cloud project, local-workspace for a local one. */
export function readPulledRender(root: string): Promise<PulledRender> {
  const state = requireProjectState(root);
  const spec = readSpecSnapshot(new DiskStore(root));
  if (spec === undefined || spec === null) throw new CliError('usage', 'nothing is pulled into this folder yet, so there is no render to compare with', 'Run `genara pull` first.');
  return backendOf(state) === 'local' ? renderPulled(state.projectId) : fetchPulled(root, spec);
}
