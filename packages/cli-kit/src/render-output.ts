import { CliError } from '../../core/src/errors';

// A render error the person can act on: what is wrong, and the command that fixes it.
const KNOWN: Record<string, { message: string; hint: string }> = {
  ERR_NO_PLUGIN_ENABLED: {
    message: 'no plugin is enabled in this project, so there is nothing to render',
    hint: 'Enable one, for example `genara model plugins update genara/nestjs --enabled`; `genara plugin list` shows them all.',
  },
};

/**
 * A merge that left .rej files is a conflict; every other failed render is a plain error. The plugins' own lines are
 * above it, except under --quiet, which hides them: the hint then says how to see them.
 */
export function buildRenderError(result: { conflicts?: string[]; errors?: string[] }, options: { quiet?: boolean } = {}): CliError {
  if (result.conflicts && result.conflicts.length > 0) {
    return new CliError('conflict', `${result.conflicts.length} file(s) conflict; see the .rej files next to them`, 'Merge each .rej by hand, delete it, then render again.');
  }
  const errors = result.errors ?? [];
  const known = errors.length === 1 ? KNOWN[errors[0]!] : undefined;
  if (known) return new CliError('render_failed', known.message, known.hint);
  return new CliError('render_failed', errors.join('; ') || 'render failed', options.quiet ? 'Run it again without --quiet to see what the plugins said.' : 'See the messages above.');
}
