import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/renovate',
  version: '0.7.0',
  displayName: 'Dependency updates (Renovate)',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'renovate.json5 at the repository root, so Renovate opens pull requests for outdated dependencies. The range strategy, schedule, automerge, labels, ignored paths and the pull request limit are options.',
  vendor: 'Genara',
  category: 'foundation',
  docsUrl: 'https://docs.renovatebot.com/configuration-options/',
  engines: { genara: '^2.6.0' },
  main: 'src/apply.ts',
  ownedPaths: ['renovate.json5'],
  dependencies: {},
  extends: {},
  compatibleWith: {},
  conflictsWith: ['genara/dependency-updates'],
  target: 'project',
  contributes: {
    options: [
      {
        kind: 'enum',
        key: 'rangeStrategy',
        label: 'Version range strategy',
        description: 'How Renovate rewrites a version range in package.json when it updates a dependency.',
        default: 'bump',
        values: [
          { value: 'bump', label: 'Bump the range on every update' },
          { value: 'replace', label: 'Replace only when the new version falls outside' },
          { value: 'auto', label: 'Let Renovate decide per package manager' },
          { value: 'pin', label: 'Pin exact versions' },
        ],
      },
      {
        kind: 'texts',
        key: 'schedule',
        label: 'Schedule',
        description:
          'When Renovate may open pull requests, one entry per line, for example "before 5am on monday". Empty means at any time.',
        default: [],
        // Renovate's natural-language or cron schedule: words, digits, spaces and the cron characters : , * / -.
        pattern: '[A-Za-z0-9 :,*/-]+',
        maxLength: 100,
        placeholder: 'before 5am on monday',
        maxEntries: 5,
      },
      {
        kind: 'text',
        key: 'timezone',
        label: 'Time zone of the schedule',
        description: 'An IANA time zone such as Europe/Berlin. Empty means UTC. It only applies when a schedule is set.',
        default: '',
        // Empty, or an IANA name: a region of letters, then up to two slash-separated parts such as Europe/Berlin.
        pattern: '([A-Za-z_]+(/[A-Za-z0-9_+-]+){0,2})?',
        maxLength: 64,
        placeholder: 'Europe/Berlin',
      },
      {
        kind: 'boolean',
        key: 'automerge',
        label: 'Merge updates automatically',
        description:
          'Renovate merges a passing update on its own. Leave it off unless the project has tests that would catch a bad update.',
        default: false,
      },
      {
        kind: 'texts',
        key: 'labels',
        label: 'Pull request labels',
        description: 'Labels Renovate puts on every pull request, one per line.',
        default: [],
        // A label: starts with a letter or digit, then letters, digits, spaces and . _ : / -.
        pattern: '[A-Za-z0-9][A-Za-z0-9 ._:/-]*',
        maxLength: 50,
        placeholder: 'dependencies',
        maxEntries: 10,
      },
      {
        kind: 'paths',
        key: 'ignorePaths',
        label: 'Ignored paths',
        description: 'Paths Renovate leaves alone, as globs relative to the repository root.',
        default: [],
        placeholder: '**/legacy/**',
        maxEntries: 20,
      },
      {
        kind: 'number',
        key: 'prConcurrentLimit',
        label: 'Open pull requests at once',
        description: 'The most pull requests Renovate keeps open. 0 leaves Renovate at its own default.',
        default: 0,
        min: 0,
        max: 100,
      },
    ],
  },
});

export default manifestSource;
