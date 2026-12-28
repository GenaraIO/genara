import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

// The version the command line goes out with, chosen by npm-publish.yml, so that a change needs no version bump by
// hand. genara has one version for its five packages (scripts/cli-version.ts); the repository holds the least one:
//   - higher than every version on npm, staged ones included: that one, as set by hand (a new minor, say);
//   - else the packages are built at the newest version on npm and compared with it (npm diff). When one differs,
//     the next patch goes out (0.3.0 on npm, a change: 0.3.1); when none does, nothing goes out.
// A version that waits for its approval holds back the next: approve or reject it first. GitHub Actions cannot list those
// (npm refuses it to a trusted publisher's token), there stage-npm.sh names them when npm refuses the version.
//
//   bun scripts/cli-release.ts       builds dist/npm/<service> at the chosen version; prints it, or nothing to release
// In GitHub Actions it writes version=<version> or version= (nothing) to $GITHUB_OUTPUT.

const root = resolve(import.meta.dir, '..');

export type Released = { published: string[]; staged: string[] };

const parse = (version: string): number[] => version.split(/[.+-]/).slice(0, 3).map((part) => Number(part) || 0);
const isPrerelease = (version: string): boolean => version.includes('-');

/** Versions in semver order of their numbers; a prerelease (npm's 0.0.0-stage placeholder) counts for nothing. */
export function compareVersions(left: string, right: string): number {
  const [a, b] = [parse(left), parse(right)];
  for (let index = 0; index < 3; index++) if (a[index] !== b[index]) return a[index]! - b[index]!;
  return 0;
}

export const nextPatch = (version: string): string => {
  const [major, minor, patch] = parse(version);
  return `${major}.${minor}.${patch! + 1}`;
};

export type Decision =
  | { kind: 'release'; version: string; reason: string }
  | { kind: 'compare'; version: string }
  | { kind: 'wait'; reason: string };

/** What to do, from the repository's version and what npm has of each package. */
export function decide(repo: string, packages: Map<string, Released>): Decision {
  const all = [...packages.values()];
  const staged = [...packages].flatMap(([name, released]) => released.staged.map((version) => `${name}@${version}`));
  if (staged.length > 0) return { kind: 'wait', reason: `${staged.join(', ')} waits for its approval: approve or reject it on npmjs.com, then run the workflow again` };
  const versions = all.flatMap((released) => released.published).filter((version) => !isPrerelease(version));
  const top = versions.reduce<string | null>((best, version) => (best === null || compareVersions(version, best) > 0 ? version : best), null);
  if (top === null || compareVersions(repo, top) > 0) return { kind: 'release', version: repo, reason: top === null ? 'nothing of it is on npm yet' : `the repository's ${repo} is newer than ${top} on npm` };
  // A package that lacks the newest version (it went out without it) gets it as it is now.
  const lacking = [...packages].filter(([, released]) => !released.published.includes(top)).map(([name]) => name);
  if (lacking.length > 0) return { kind: 'release', version: top, reason: `${lacking.join(', ')} lacks ${top}` };
  return { kind: 'compare', version: top };
}

// Files that change the page on npm, not the program: a change in them alone is no release.
const IGNORED = new Set(['README.md', 'LICENSE.md']);

/** Whether the built package differs from its version on npm, by the files npm diff names. */
export const differs = (changedFiles: string[]): boolean => changedFiles.some((file) => !IGNORED.has(file));

type CliPackage = { name: string; dir: string };

function cliPackages(): CliPackage[] {
  const services = join(root, 'services');
  return readdirSync(services).flatMap((service) => {
    const file = join(services, service, 'package.json');
    if (!existsSync(file)) return [];
    const name = (JSON.parse(readFileSync(file, 'utf8')) as { genara?: { package?: string } }).genara?.package;
    return name ? [{ name, dir: join(root, 'dist', 'npm', service) }] : [];
  });
}

const run = (command: string, args: string[], cwd = root): string => execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const quiet = (command: string, args: string[], cwd = root): string => {
  try {
    return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
};

function readReleased(name: string): Released {
  const versions = quiet('npm', ['view', name, 'versions', '--json']).trim();
  const published = versions ? ([] as string[]).concat(JSON.parse(versions) as string | string[]) : [];
  const list = quiet('npm', ['stage', 'list', name, '--json']).trim();
  const rows = list ? (JSON.parse(list) as unknown) : [];
  const staged = (Array.isArray(rows) ? rows : []).flatMap((row: { version?: unknown; status?: unknown }) => (typeof row.version === 'string' && (row.status === undefined || row.status === 'staged') ? [row.version] : []));
  return { published, staged };
}

function buildAt(version: string): void {
  run('bun', ['scripts/cli-version.ts', version]);
  run('bun', ['scripts/build-cli.ts']);
}

function finish(version: string, line: string): void {
  console.log(line);
  if (process.env.GITHUB_OUTPUT) execFileSync('sh', ['-c', `echo "version=${version}" >> "$GITHUB_OUTPUT"`]);
}

if (import.meta.main) {
  const repo = run('bun', ['scripts/cli-version.ts']).trim();
  const packages = cliPackages();
  const released = new Map(packages.map((pkg) => [pkg.name, readReleased(pkg.name)]));
  const decision = decide(repo, released);
  if (decision.kind === 'wait') finish('', `nothing to release: ${decision.reason}`);
  else if (decision.kind === 'release') {
    buildAt(decision.version);
    finish(decision.version, `release ${decision.version}: ${decision.reason}`);
  } else {
    buildAt(decision.version);
    const changed = packages.filter((pkg) => differs(run('npm', ['diff', `--diff=${pkg.name}@${decision.version}`, '--diff=.', '--diff-name-only'], pkg.dir).split('\n').filter(Boolean)));
    if (changed.length === 0) finish('', `nothing to release: the build is ${decision.version} on npm`);
    else {
      const next = nextPatch(decision.version);
      buildAt(next);
      finish(next, `release ${next}: ${changed.map((pkg) => pkg.name).join(', ')} changed since ${decision.version}`);
    }
  }
}
