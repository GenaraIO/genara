/**
 * The interpreter that runs generated Python: python3 when it has the packages (CI installs them per
 * apk in plugin-werkzeuge.sh), else `uv run --with` on a developer machine. Neither found is an error.
 */
export function findPython(packages: string[], modules: string[]): string[] {
  const probe = `import ${modules.join(', ')}`;
  if (Bun.which('python3') !== null && Bun.spawnSync(['python3', '-c', probe]).exitCode === 0) return ['python3'];
  if (Bun.which('uv') !== null) return ['uv', 'run', '--quiet', '--no-project', ...packages.flatMap((name) => ['--with', name]), 'python'];
  throw new Error(`neither python3 with ${modules.join(', ')} nor uv is on PATH`);
}
