import { CliError } from '../../core/src/errors';

// A render error the person can act on: what is wrong, and the command that fixes it.
const KNOWN: Record<string, { message: string; hint: string }> = {
  ERR_NO_PLUGIN_ENABLED: {
    message: 'no plugin is enabled in this project, so there is nothing to render',
    hint: 'Install one, for example `genara install genara/nestjs`; `genara plugin list` shows them all.',
  },
};

// Matches the refusal of a manifest field this genara does not know, not other manifest errors.
const UNKNOWN_FIELD = /invalid manifest: .*Unrecognized key/;

/**
 * A merge that left .rej files is a conflict; every other failed render is a plain error. The plugins' own lines are
 * above it, except under --quiet, which hides them: the hint then says how to see them.
 */
export function buildRenderError(result: { conflicts?: string[]; errors?: string[] }, options: { quiet?: boolean } = {}): CliError {
  if (result.conflicts && result.conflicts.length > 0) {
    return new CliError('conflict', `${result.conflicts.length} file(s) conflict; your version stayed there`, 'See each place with `genara conflicts`, finish it with `genara resolve <file> --take <n>`, `--theirs` or `--mine`, then render again.');
  }
  const errors = result.errors ?? [];
  const known = errors.length === 1 ? KNOWN[errors[0]!] : undefined;
  if (known) return new CliError('render_failed', known.message, known.hint);
  if (errors.some((line) => UNKNOWN_FIELD.test(line)))
    return new CliError('render_failed', errors.join('; '), 'The plugin may need a newer genara: `npm i -g @genara-io/cli@latest`, then `genara extension upgrade`.');
  return new CliError('render_failed', errors.join('; ') || 'render failed', options.quiet ? 'Run it again without --quiet to see what the plugins said.' : 'See the messages above.');
}
