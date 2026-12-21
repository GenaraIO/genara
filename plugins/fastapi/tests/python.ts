import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname } from 'node:path';

/**
 * The interpreter that runs generated Python: python3 when it has the packages (CI installs them per
 * apk in plugin-werkzeuge.sh), else `uv run --with` on a developer machine. Neither found is an error.
 */
export function findPython(packages: string[], modules: string[]): string[] {
  const probe = `import ${modules.join(', ')}`;
  // Probed outside the checkout: python3 -c imports from the working directory first, and in plugins/ the folder
  // pydantic/ would pass for the library.
  if (Bun.which('python3') !== null && Bun.spawnSync(['python3', '-c', probe], { cwd: tmpdir() }).exitCode === 0) return ['python3'];
  // Do not tidy this away: fastapi 0.165 fails every request with opentelemetry-api 1.46 (same pin as OTEL_REQUIREMENT
  // in src/files.ts, measured 2026-12-04). Lift it only when fastapi works with 1.46.
  const pinned = packages.some((name) => name.startsWith('fastapi')) ? [...packages, 'opentelemetry-api<1.46'] : packages;
  if (Bun.which('uv') !== null) return ['uv', 'run', '--quiet', '--no-project', ...pinned.flatMap((name) => ['--with', name]), 'python'];
  throw new Error(`neither python3 with ${modules.join(', ')} nor uv is on PATH`);
}

// The config io.genara.ruff writes into a service, so a check here judges what the service's CI gate judges.
const RUFF_TOML = `line-length = 120\ntarget-version = "py313"\n\n[lint]\nselect = ["E4", "E7", "E9", "F", "I", "UP", "B"]\n\n[lint.isort]\nknown-first-party = ["app"]\n\n[format]\nquote-style = "double"\n`;

/** Ruff 0.15.0 through uv on a developer machine, else the ruff on PATH (CI installs it per apk). */
function findRuff(): string[] {
  if (Bun.which('uv') !== null) return ['uv', 'tool', 'run', 'ruff@0.15.0'];
  const ruff = Bun.which('ruff');
  if (ruff !== null) return [ruff];
  throw new Error('neither uv nor ruff is on PATH');
}

/** `ruff check --no-fix` and `ruff format --check` on one file; 'clean', or what ruff reported. */
export function runRuff(path: string): string {
  const ruff = findRuff();
  const config = `${path}.ruff.toml`;
  writeFileSync(config, RUFF_TOML);
  // Run beside the file: ruff takes the working directory as the source root, and in plugins/ the folders fastapi/ and
  // pydantic/ would make those imports first-party and sort them apart from the other third-party ones.
  const cwd = dirname(path);
  const check = Bun.spawnSync([...ruff, 'check', '--no-fix', '--no-cache', '--config', config, path], { cwd });
  const format = Bun.spawnSync([...ruff, 'format', '--check', '--diff', '--no-cache', '--config', config, path], { cwd });
  if (check.exitCode === 0 && format.exitCode === 0) return 'clean';
  return `${check.stdout.toString()}${format.stdout.toString()}${format.stderr.toString()}`;
}
