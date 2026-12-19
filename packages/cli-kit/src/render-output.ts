import { CliError } from '../../core/src/errors';

// A merge that left .rej files is a conflict; every other failed render is a plain error.
export const buildRenderError = (result: { conflicts?: string[]; errors?: string[] }): CliError =>
  result.conflicts && result.conflicts.length > 0
    ? new CliError('conflict', `${result.conflicts.length} file(s) conflict; see the .rej files next to them`, 'Merge each .rej by hand, delete it, then render again.')
    : new CliError('render_failed', (result.errors ?? []).join('; ') || 'render failed', 'See the messages above.');
