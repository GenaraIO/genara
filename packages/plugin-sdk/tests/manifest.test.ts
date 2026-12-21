import { describe, expect, it } from 'bun:test';
import { checkTextValue, compileTextPattern, engineRange, parseManifestV2, pluginManifestV2Schema } from '../src/manifest';
import { configSchemaFor, defaultConfig, mergeConfig } from '../src/manifest-config';

const base = {
  manifestVersion: 2,
  id: 'genara/hello',
  version: '1.0.0',
  displayName: 'Hello',
  description: 'A test plugin.',
  vendor: 'Genara',
  engines: { genara: '^2.0.0' },
  main: 'dist/plugin.js',
};

describe('manifest v2', () => {
  it('parses a minimal manifest and fills the defaults', () => {
    const result = parseManifestV2(base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.target).toBe('service');
    expect(result.manifest.dependencies).toEqual({});
    expect(result.manifest.extends).toEqual({});
    expect(result.manifest.conflictsWith).toEqual([]);
  });

  it('takes the path of a PNG in the plugin folder as icon and iconDark, and refuses SVG and paths that leave it', () => {
    const manifest = pluginManifestV2Schema.parse({ ...base, icon: 'assets/icon.png', iconDark: 'assets/icon-dark.PNG' });
    expect([manifest.icon, manifest.iconDark]).toEqual(['assets/icon.png', 'assets/icon-dark.PNG']);
    expect(parseManifestV2({ ...base, icon: 'assets/icon.svg' })).toEqual({ ok: false, errors: ['icon: SVG is refused, an icon file is a PNG: an SVG can carry script'] });
    expect(parseManifestV2({ ...base, iconDark: 'dark.svg' }).ok).toBe(false);
    expect(parseManifestV2({ ...base, icon: '../icon.png' }).ok).toBe(false);
    expect(parseManifestV2({ ...base, icon: '/icon.png' }).ok).toBe(false);
    expect(parseManifestV2({ ...base, icon: 'icon.jpg' }).ok).toBe(false);
  });

  it('takes iconDark as a path only, never a name', () => {
    expect(parseManifestV2({ ...base, iconDark: 'nestjs' }).ok).toBe(false);
  });

  it('takes messaging as a category and still refuses one it does not know', () => {
    expect(parseManifestV2({ ...base, category: 'messaging' }).ok).toBe(true);
    expect(parseManifestV2({ ...base, category: 'brokers' }).ok).toBe(false);
  });

  it('takes an icon from PLUGIN_ICONS, leaves it out unless set, and refuses an unknown one', () => {
    expect('icon' in pluginManifestV2Schema.parse(base)).toBe(false);
    expect(pluginManifestV2Schema.parse({ ...base, icon: 'nestjs' }).icon).toBe('nestjs');
    expect(parseManifestV2({ ...base, icon: 'shield-check' }).ok).toBe(true);
    expect(parseManifestV2({ ...base, icon: 'NestJS' }).ok).toBe(false);
    expect(parseManifestV2({ ...base, icon: 'https://example.com/logo.svg' }).ok).toBe(false);
  });

  it('leaves skill out unless set, and takes it when it is', () => {
    expect('skill' in pluginManifestV2Schema.parse(base)).toBe(false);
    expect(pluginManifestV2Schema.parse({ ...base, skill: '# Task\nDo it.' }).skill).toBe('# Task\nDo it.');
    expect(parseManifestV2({ ...base, skill: ' ' }).ok).toBe(false);
  });

  it('refuses the retired deterministic flag: every plugin is deterministic now', () => {
    expect(parseManifestV2({ ...base, deterministic: false }).ok).toBe(false);
  });

  it('rejects ids that are not reverse-DNS', () => {
    for (const id of ['zod', 'io.', '.genara', 'Io.Genara.Zod', 'io..genara']) {
      expect(parseManifestV2({ ...base, id }).ok).toBe(false);
    }
  });

  it('rejects a traversing main path', () => {
    expect(parseManifestV2({ ...base, main: '../evil.js' }).ok).toBe(false);
    expect(parseManifestV2({ ...base, main: '/abs.js' }).ok).toBe(false);
  });

  it('rejects an id that is both a hard dependency and an extends target', () => {
    const result = parseManifestV2({
      ...base,
      dependencies: { 'genara/core': '^1.0.0' },
      extends: { 'genara/core': '^1.0.0' },
    });
    expect(result.ok).toBe(false);
  });

  it('rejects invalid semver ranges with a named path', () => {
    const result = parseManifestV2({ ...base, engines: { genara: 'not-a-range' } });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.some((error) => error.includes('engines.genara'))).toBe(true);
  });

  it('still parses engines.templify from manifests published before the rename, unchanged', () => {
    const result = parseManifestV2({ ...base, engines: { templify: '^2.0.0' } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.engines).toEqual({ templify: '^2.0.0' });
    expect(engineRange(result.manifest)).toBe('^2.0.0');
  });

  it('wants exactly one of engines.genara and engines.templify', () => {
    for (const engines of [{}, { spec: '^9.0.0' }, { genara: '^2.0.0', templify: '^2.0.0' }]) {
      const result = parseManifestV2({ ...base, engines });
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.errors.some((error) => error.startsWith('engines.genara'))).toBe(true);
    }
  });
});

describe('config merge', () => {
  const manifest = pluginManifestV2Schema.parse({
    ...base,
    contributes: {
      options: [
        { key: 'semi', label: 'Semicolons', kind: 'boolean', default: true },
        { key: 'width', label: 'Width', kind: 'number', default: 80, min: 40, max: 200 },
      ],
      rules: [{ id: 'no-any', label: 'No any', description: '', default: 'warn' }],
    },
  });

  it('builds defaults from contributes', () => {
    expect(defaultConfig(manifest)).toEqual({
      options: { semi: true, width: 80 },
      rules: { 'no-any': 'warn' },
    });
  });

  it('overlays stored values and drops unknown keys', () => {
    const merged = mergeConfig(manifest, {
      options: { semi: false, unknown: 1 as never },
      rules: { 'no-any': 'error' },
    });
    expect(merged.options).toEqual({ semi: false, width: 80 });
    expect(merged.rules).toEqual({ 'no-any': 'error' });
  });
});

// A plugin that conflicts with itself is never installable, so the manifest gate says so at
// publish time rather than letting the resolver puzzle over it.
describe('self-conflict', () => {
  it('rejects a plugin that lists its own id under conflictsWith', () => {
    const result = parseManifestV2({ ...base, conflictsWith: ['genara/hello'] });

    expect(result.ok).toBe(false);
  });

  it('accepts a conflict with somebody else', () => {
    expect(parseManifestV2({ ...base, conflictsWith: ['genara/other'] }).ok).toBe(true);
  });
});

// Strict on purpose: a typo in a builder table has to fail at publish, not in the importer.
describe('contributes.enforcesAccess', () => {
  it('accepts known actor types and refuses an unknown or empty list', () => {
    const withTypes = (enforcesAccess: unknown) => parseManifestV2({ ...base, contributes: { enforcesAccess } });
    const parsed = withTypes(['ROLE', 'AUTHENTICATED']);
    expect(parsed.ok && parsed.manifest.contributes.enforcesAccess).toEqual(['ROLE', 'AUTHENTICATED']);
    expect(withTypes(['GROUP']).ok).toBe(false);
    expect(withTypes([]).ok).toBe(false);
  });
});

describe('contributes.databaseLayout', () => {
  it('accepts known database kinds and refuses an unknown kind, an empty list or another key', () => {
    const withLayout = (databaseLayout: unknown) => parseManifestV2({ ...base, contributes: { databaseLayout } });
    const parsed = withLayout({ kinds: ['relational', 'collection'] });
    expect(parsed.ok && parsed.manifest.contributes.databaseLayout).toEqual({ kinds: ['relational', 'collection'] });
    expect(withLayout({ kinds: ['postgresql'] }).ok).toBe(false);
    expect(withLayout({ kinds: [] }).ok).toBe(false);
    expect(withLayout({ kinds: ['relational'], engines: ['postgresql'] }).ok).toBe(false);
  });
});

describe('recognizes', () => {
  const chain = {
    kind: 'chain',
    module: 'zod',
    root: 'z',
    objectFns: ['object'],
    alsoReads: { uuid: 'STRING' },
    preferOnRead: { 'z.number()': 'NUMBER' },
  };

  it('accepts a chain grammar and a decorator grammar', () => {
    expect(parseManifestV2({ ...base, recognizes: chain }).ok).toBe(true);
    expect(
      parseManifestV2({
        ...base,
        recognizes: { kind: 'decorator', module: 'class-validator', unmappable: ['Min'] },
      }).ok,
    ).toBe(true);
  });

  it('reads formats as constraints and the keys of a decorator options object', () => {
    const decorator = {
      kind: 'decorator',
      module: '@nestjs/swagger',
      formats: { IsEmail: 'email' },
      optionKeys: { required: 'required', isArray: 'isArray', type: 'type' },
    };
    expect(parseManifestV2({ ...base, recognizes: decorator }).ok).toBe(true);
    expect(parseManifestV2({ ...base, recognizes: { ...decorator, formats: { IsEmail: 'EMAIL' } } }).ok).toBe(false);
    expect(parseManifestV2({ ...base, recognizes: { ...decorator, optionKeys: { each: 'each' } } }).ok).toBe(false);
  });

  it('is absent unless declared', () => {
    const result = parseManifestV2(base);
    expect(result.ok && result.manifest.recognizes).toBeUndefined();
  });

  it('rejects a chain grammar without its root identifier', () => {
    const result = parseManifestV2({ ...base, recognizes: { ...chain, root: undefined } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join('\n')).toContain('root');
  });

  it('rejects unknown keys, like every other block', () => {
    expect(parseManifestV2({ ...base, recognizes: { ...chain, typeMap: {} } }).ok).toBe(false);
  });
});

describe('option texts', () => {
  it('keeps a change warning on an option and a description on an enum value', () => {
    const result = parseManifestV2({
      ...base,
      contributes: {
        options: [
          {
            key: 'version',
            label: 'Version',
            kind: 'enum',
            default: '17',
            changeWarning: 'A new major upgrades the database offline.',
            values: [
              { value: '17', label: '17' },
              { value: '18', label: '18', description: 'The newest major.' },
            ],
          },
        ],
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const option = result.manifest.contributes?.options?.[0];
    expect(option?.changeWarning).toBe('A new major upgrades the database offline.');
    expect(option?.kind === 'enum' ? option.values[1]?.description : undefined).toBe('The newest major.');
  });

  it('refuses an empty change warning', () => {
    const result = parseManifestV2({
      ...base,
      contributes: { options: [{ key: 'on', label: 'On', kind: 'boolean', default: true, changeWarning: '' }] },
    });
    expect(result.ok).toBe(false);
  });
});

// The schema a stored config is validated against, derived from what the manifest declares.
// It is the only thing between a user's saved settings and the renderer: an option the manifest
// dropped must stop validating, and a value outside the declared range must not get through.
describe('configSchemaFor', () => {
  const manifest = pluginManifestV2Schema.parse({
    ...base,
    contributes: {
      options: [
        { key: 'semi', label: 'Semicolons', kind: 'boolean', default: true },
        { key: 'width', label: 'Width', kind: 'number', default: 80, min: 40, max: 200 },
        { key: 'ignore', label: 'Ignore', kind: 'paths', default: ['dist'], maxEntries: 2 },
        {
          key: 'mode',
          label: 'Mode',
          kind: 'enum',
          default: 'all',
          values: [
            { value: 'all', label: 'All' },
            { value: 'none', label: 'None' },
          ],
        },
      ],
      rules: [{ id: 'no-any', label: 'No any', description: '', default: 'warn' }],
    },
  });

  const schema = () => configSchemaFor(manifest);

  it('accepts a config that names every declared option and rule', () => {
    const parsed = schema().safeParse({
      options: { semi: false, width: 120, ignore: ['dist', 'build'], mode: 'none' },
      rules: { 'no-any': 'error' },
    });

    expect(parsed.success).toBe(true);
  });

  it('accepts a partial config, and an empty one', () => {
    expect(schema().safeParse({ options: { semi: true } }).success).toBe(true);
    expect(schema().safeParse({}).success).toBe(true);
  });

  // Strict, deliberately: a key the manifest no longer declares is a stale setting, and
  // silently ignoring it would render with a value the plugin cannot read.
  it('refuses an option the manifest does not declare', () => {
    expect(schema().safeParse({ options: { gone: 1 } }).success).toBe(false);
  });

  it('refuses a rule the manifest does not declare', () => {
    expect(schema().safeParse({ rules: { 'no-such-rule': 'error' } }).success).toBe(false);
  });

  it.each([
    ['a boolean that is not one', { semi: 'yes' }],
    ['a number below the declared minimum', { width: 10 }],
    ['a number above the declared maximum', { width: 999 }],
    ['a fractional number where an integer is declared', { width: 80.5 }],
    ['an enum value outside the declared list', { mode: 'some' }],
    ['more path entries than declared', { ignore: ['a', 'b', 'c'] }],
    ['a path that traverses upwards', { ignore: ['../secrets'] }],
  ])('refuses %s', (_label, options) => {
    expect(schema().safeParse({ options }).success).toBe(false);
  });

  it('refuses a severity that is not one of the three', () => {
    expect(schema().safeParse({ rules: { 'no-any': 'shout' } }).success).toBe(false);
  });

  // A plugin without contributes still gets a schema -- an empty one, which accepts an empty
  // config and nothing else.
  it('builds an empty schema for a manifest that contributes nothing', () => {
    const bare = configSchemaFor(pluginManifestV2Schema.parse(base));

    expect(bare.safeParse({}).success).toBe(true);
    expect(bare.safeParse({ options: { anything: 1 } }).success).toBe(false);
  });
});

describe('contributes.persistence', () => {
  const offer = { id: 'sqlite', scope: 'relational', binding: 'database', name: 'SQLite', mark: 'Sq', description: 'One file, no server.' };
  const parse = (persistence: unknown) => parseManifestV2({ ...base, contributes: { persistence } });

  it('accepts an offering with tags and a library, for every scope and binding', () => {
    expect(parse([{ ...offer, tags: ['file'], library: { name: 'Prisma', detail: 'libsql adapter' } }]).ok).toBe(true);
    for (const scope of ['relational', 'collection', 'keyvalue', 'vector']) expect(parse([{ ...offer, scope }]).ok).toBe(true);
    expect(parse([{ ...offer, scope: 'bucket' }]).ok).toBe(false);
    expect(parse([{ ...offer, binding: 'project' }]).ok).toBe(true);
  });

  it('is absent unless declared', () => {
    const result = parseManifestV2(base);
    expect(result.ok && result.manifest.contributes.persistence).toBeFalsy();
  });

  it('rejects an id with capitals or a leading digit', () => {
    expect(parse([{ ...offer, id: 'SQLite' }]).ok).toBe(false);
    expect(parse([{ ...offer, id: '1sql' }]).ok).toBe(false);
  });

  it('rejects an unknown scope or binding, a mark longer than three letters and an unknown key', () => {
    expect(parse([{ ...offer, scope: 'graph' }]).ok).toBe(false);
    expect(parse([{ ...offer, binding: 'service' }]).ok).toBe(false);
    expect(parse([{ ...offer, mark: 'Sqlt' }]).ok).toBe(false);
    expect(parse([{ ...offer, color: 'red' }]).ok).toBe(false);
  });
});

describe('contributes.persistence listTypes', () => {
  const offer = { id: 'postgresql', scope: 'relational', binding: 'project', name: 'PostgreSQL', mark: 'Pg', description: 'Tables.' };
  const listType = { id: 'array', name: 'List', elementTypes: ['text'] };
  const parse = (listTypes: unknown) => parseManifestV2({ ...base, contributes: { persistence: [{ ...offer, listTypes }] } });

  it('accepts a list type over known column types', () => {
    expect(parse([listType]).ok).toBe(true);
  });

  it('rejects an empty element list, an unknown column type, a bad id and an unknown key', () => {
    expect(parse([{ ...listType, elementTypes: [] }]).ok).toBe(false);
    expect(parse([{ ...listType, elementTypes: ['varchar'] }]).ok).toBe(false);
    expect(parse([{ ...listType, id: 'Array' }]).ok).toBe(false);
    expect(parse([{ ...listType, color: 'red' }]).ok).toBe(false);
  });
});

describe('contributes.jobRuntimes', () => {
  const runtime = { id: 'workload', name: 'Own workload', mark: 'Wl', description: 'A CronJob with its own image.' };
  const parse = (jobRuntimes: unknown) => parseManifestV2({ ...base, contributes: { jobRuntimes } });

  it('accepts a way of running a job, with and without the default flag', () => {
    expect(parse([runtime]).ok).toBe(true);
    expect(parse([{ ...runtime, default: true }]).ok).toBe(true);
  });

  it('is absent unless declared', () => {
    const result = parseManifestV2(base);
    expect(result.ok && result.manifest.contributes.jobRuntimes).toBeFalsy();
  });

  it('rejects a bad id, a mark longer than three letters and an unknown key', () => {
    expect(parse([{ ...runtime, id: 'Workload' }]).ok).toBe(false);
    expect(parse([{ ...runtime, mark: 'Wkld' }]).ok).toBe(false);
    expect(parse([{ ...runtime, color: 'red' }]).ok).toBe(false);
  });
});

describe('plugin ids', () => {
  const parseId = (id: string) => parseManifestV2({ ...base, id });

  it('takes a reverse-DNS id and a namespace path', () => {
    expect(parseId('genara/zod').ok).toBe(true);
    expect(parseId('genara/zod').ok).toBe(true);
    expect(parseId('acme/team-x/plugin').ok).toBe(true);
  });

  it('refuses a bare name, an empty segment, a capital and a digit first', () => {
    for (const id of ['zod', 'genara//zod', 'genara/', 'Genara/zod', 'genara/Zod', '1acme/zod']) {
      expect(parseId(id).ok).toBe(false);
    }
  });
});

describe('contributes.externalTool', () => {
  const tool = { name: 'GitLab CE', description: 'The code host the team pushes to.', endpoints: [{ key: 'api', name: 'REST API' }, { key: 'ssh_git', name: 'Git over SSH', description: 'Port 22.' }] };
  const parse = (externalTool: unknown) => parseManifestV2({ ...base, contributes: { externalTool } });

  it('accepts a tool with and without endpoints', () => {
    expect(parse(tool).ok).toBe(true);
    expect(parse({ name: tool.name, description: tool.description }).ok).toBe(true);
  });

  it('is absent unless declared', () => {
    const result = parseManifestV2(base);
    expect(result.ok && result.manifest.contributes.externalTool).toBeFalsy();
  });

  it('rejects an endpoint key with a slash, a missing description and an unknown key', () => {
    expect(parse({ ...tool, endpoints: [{ key: 'no/slash', name: 'x' }] }).ok).toBe(false);
    expect(parse({ name: 'GitLab' }).ok).toBe(false);
    expect(parse({ ...tool, image: 'gitlab/gitlab-ce' }).ok).toBe(false);
  });
});

// A text option is a pattern the manifest ships and the browser and plugin-service run against user input.
describe('text options', () => {
  // A host name: dot-separated labels of lowercase letters, digits and dashes.
  const hostPattern = '[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+';
  const withOptions = (options: unknown[]) => ({ ...base, contributes: { options } });
  const hostText = { key: 'host', label: 'Host', kind: 'text', default: 'app.example.com', pattern: hostPattern, maxLength: 253 };
  const hostList = { key: 'hosts', label: 'Hosts', kind: 'texts', default: ['a.example.com'], pattern: hostPattern, maxLength: 200, maxEntries: 3 };

  it('parses a text and a texts option and copies the list default', () => {
    const parsed = pluginManifestV2Schema.safeParse(withOptions([{ ...hostText, maxLength: 200 }, hostList]));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const config = defaultConfig(parsed.data);
    expect(config.options).toEqual({ host: 'app.example.com', hosts: ['a.example.com'] });
    expect(config.options.hosts).not.toBe(parsed.data.contributes.options![1]!.default);
  });

  it('refuses a pattern that does not compile, a default outside its own pattern and too many defaults', () => {
    const issues = (option: unknown) => {
      const result = parseManifestV2(withOptions([option]));
      return result.ok ? [] : result.errors;
    };
    expect(issues({ ...hostText, maxLength: 200, pattern: '(' }).join()).toContain('valid regular expression');
    expect(issues({ ...hostText, maxLength: 200, default: 'NOT A HOST' }).join()).toContain('default does not fit');
    expect(issues({ ...hostText, maxLength: 5, default: 'app.example.com' }).join()).toContain('default does not fit');
    expect(issues({ ...hostList, maxEntries: 1, default: ['a.example.com', 'b.example.com'] }).join()).toContain('More default entries');
  });

  it('refuses a pattern that can backtrack without bound, before its default runs', () => {
    const issues = (pattern: string, value = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!') => {
      const result = parseManifestV2(withOptions([{ ...hostText, maxLength: 200, pattern, default: value }]));
      return result.ok ? [] : result.errors;
    };
    expect(issues('(a+)+').join()).toContain('supported subset');
    expect(issues('(a|a)*').join()).toContain('supported subset');
    expect(issues('(?=a)a').join()).toContain('supported subset');
    expect(issues(hostPattern, 'app.example.com')).toEqual([]);
  });

  it('caps the length at 200 and the entries at 50', () => {
    expect(parseManifestV2(withOptions([{ ...hostText, maxLength: 201 }])).ok).toBe(false);
    expect(parseManifestV2(withOptions([{ ...hostList, maxEntries: 51 }])).ok).toBe(false);
  });

  it('checks the length before the pattern and matches the whole value', () => {
    const option = { pattern: 'a+', maxLength: 3 };
    expect(checkTextValue(option, 'aaaa')).toContain('Longer');
    expect(checkTextValue(option, 'ab')).toContain('format');
    expect(checkTextValue(option, 'aa')).toBeNull();
    expect(compileTextPattern('a|b').test('ab')).toBe(false);
  });

  it('validates a stored config against the pattern and the entry limit, and keeps lists out of scalars', () => {
    const manifest = pluginManifestV2Schema.parse(withOptions([{ ...hostText, maxLength: 200 }, hostList]));
    const schema = configSchemaFor(manifest);
    expect(schema.safeParse({ options: { host: 'b.example.com', hosts: ['a.example.com', 'b.example.com'] } }).success).toBe(true);
    expect(schema.safeParse({ options: { host: 'nope' } }).success).toBe(false);
    expect(schema.safeParse({ options: { hosts: ['a.example.com', 'b.example.com', 'c.example.com', 'd.example.com'] } }).success).toBe(false);
    expect(schema.safeParse({ options: { hosts: ['bad host'] } }).success).toBe(false);
    expect(mergeConfig(manifest, { options: { hosts: 'a.example.com' } }).options.hosts).toEqual(['a.example.com']);
    expect(mergeConfig(manifest, { options: { host: 'z.example.com' } }).options.host).toBe('z.example.com');
  });
});

describe('serviceGroups options', () => {
  const withOptions = (options: unknown[]) => ({ ...base, contributes: { options } });
  const groups = { key: 'groups', label: 'Groups', kind: 'serviceGroups', default: [], maxGroups: 3 };
  const parse = (option: unknown) => parseManifestV2(withOptions([option]));

  it('parses the option and copies its default groups', () => {
    const manifest = pluginManifestV2Schema.parse(withOptions([{ ...groups, default: [{ name: 'api', serviceIds: ['a', 'b'] }] }]));
    const config = defaultConfig(manifest);
    expect(config.options.groups).toEqual([{ name: 'api', serviceIds: ['a', 'b'] }]);
    const stored = (manifest.contributes.options![0] as { default: { serviceIds: string[] }[] }).default;
    expect((config.options.groups as { serviceIds: string[] }[])[0]!.serviceIds).not.toBe(stored[0]!.serviceIds);
  });

  it('refuses defaults that repeat a name, share a service or exceed the group limit', () => {
    const errors = (value: unknown[]) => {
      const result = parse({ ...groups, default: value, maxGroups: 2 });
      return result.ok ? '' : result.errors.join();
    };
    expect(errors([{ name: 'api', serviceIds: ['a'] }, { name: 'api', serviceIds: ['b'] }])).toContain('used twice');
    expect(errors([{ name: 'api', serviceIds: ['a'] }, { name: 'web', serviceIds: ['a'] }])).toContain('one group only');
    expect(errors([{ name: 'a', serviceIds: ['1'] }, { name: 'b', serviceIds: ['2'] }, { name: 'c', serviceIds: ['3'] }])).toContain('More default groups');
    expect(errors([{ name: 'Bad Name', serviceIds: ['a'] }])).not.toBe('');
    expect(parse({ ...groups, maxGroups: 21 }).ok).toBe(false);
  });

  it('checks a stored config and keeps only valid groups when merging', () => {
    const manifest = pluginManifestV2Schema.parse(withOptions([groups]));
    const schema = configSchemaFor(manifest);
    const valid = [{ name: 'api', serviceIds: ['a', 'b'] }];
    expect(schema.safeParse({ options: { groups: valid } }).success).toBe(true);
    expect(schema.safeParse({ options: { groups: [...valid, { name: 'web', serviceIds: ['b'] }] } }).success).toBe(false);
    expect(schema.safeParse({ options: { groups: [{ name: 'api', serviceIds: [] }] } }).success).toBe(false);
    expect(schema.safeParse({ options: { groups: [{ name: 'api', serviceIds: ['a'], extra: 1 }] } }).success).toBe(false);
    expect(mergeConfig(manifest, { options: { groups: valid } }).options.groups).toEqual(valid);
    expect(mergeConfig(manifest, { options: { groups: 'api' } }).options.groups).toEqual([]);
    expect(mergeConfig(manifest, { options: { groups: [{ name: 'api', serviceIds: ['a'] }, { name: 'api', serviceIds: ['b'] }] } }).options.groups).toEqual([]);
  });
});

describe('groups options', () => {
  const withOptions = (options: unknown[]) => ({ ...base, contributes: { options } });
  const groups = { key: 'groups', label: 'Groups', kind: 'groups', of: 'databases', default: [], maxGroups: 3 };
  const parse = (option: unknown) => parseManifestV2(withOptions([option]));

  it('parses groups of databases and copies the default', () => {
    const manifest = pluginManifestV2Schema.parse(withOptions([{ ...groups, default: [{ name: 'main', databaseIds: ['a', 'b'] }] }]));
    expect(defaultConfig(manifest).options.groups).toEqual([{ name: 'main', databaseIds: ['a', 'b'] }]);
  });

  it('groups services the way serviceGroups does', () => {
    const manifest = pluginManifestV2Schema.parse(withOptions([{ ...groups, of: 'services', default: [{ name: 'api', serviceIds: ['a'] }] }]));
    expect(defaultConfig(manifest).options.groups).toEqual([{ name: 'api', serviceIds: ['a'] }]);
  });

  it('refuses a default that repeats a name, shares a database, exceeds the limit or names the wrong members', () => {
    const errors = (value: unknown[], extra = {}) => {
      const result = parse({ ...groups, default: value, maxGroups: 2, ...extra });
      return result.ok ? '' : result.errors.join();
    };
    expect(errors([{ name: 'a', databaseIds: ['1'] }, { name: 'a', databaseIds: ['2'] }])).toContain('used twice');
    expect(errors([{ name: 'a', databaseIds: ['1'] }, { name: 'b', databaseIds: ['1'] }])).toContain('A database can belong to one group only');
    expect(errors([{ name: 'a', databaseIds: ['1'] }, { name: 'b', databaseIds: ['2'] }, { name: 'c', databaseIds: ['3'] }])).toContain('More default groups');
    expect(errors([{ name: 'a', serviceIds: ['1'] }])).not.toBe('');
    expect(parse({ ...groups, of: 'tables' }).ok).toBe(false);
  });

  it('checks a stored config and keeps only valid groups when merging', () => {
    const manifest = pluginManifestV2Schema.parse(withOptions([groups]));
    const schema = configSchemaFor(manifest);
    const valid = [{ name: 'main', databaseIds: ['a', 'b'] }];
    expect(schema.safeParse({ options: { groups: valid } }).success).toBe(true);
    expect(schema.safeParse({ options: { groups: [...valid, { name: 'other', databaseIds: ['b'] }] } }).success).toBe(false);
    expect(schema.safeParse({ options: { groups: [{ name: 'main', serviceIds: ['a'] }] } }).success).toBe(false);
    expect(mergeConfig(manifest, { options: { groups: valid } }).options.groups).toEqual(valid);
    expect(mergeConfig(manifest, { options: { groups: [{ name: 'main', serviceIds: ['a'] }] } }).options.groups).toEqual([]);
  });
});
