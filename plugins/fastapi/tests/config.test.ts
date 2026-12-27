import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectSettings, renderConfig, type Setting } from '../src/config';
import type { Spec } from '../src/spec';
import { renderFiles, RICH_SPEC } from './fixtures';
import { findPython, runRuff } from './python';

const files = await renderFiles(RICH_SPEC);
const read = (path: string) => files.find((file) => file.path === path)?.text;
const plain = (...keys: string[]): Setting[] => keys.map((key) => ({ key, secret: false }));

describe('app/config.py', () => {
  it('is written for a service with variables, and main.py loads it at startup', () => {
    const config = read('services/billing-api/app/config.py')!;
    expect(config).toContain('from pydantic_settings import BaseSettings, SettingsConfigDict');
    expect(config).toContain('    model_config = SettingsConfigDict(\n        case_sensitive=True, env_ignore_empty=True, extra="ignore", hide_input_in_errors=True\n    )\n');
    expect(config).toContain('    api_key: str = Field(min_length=1, validation_alias="API_KEY", repr=False)');
    expect(config).toContain('    greeting: str = Field(min_length=1, validation_alias="GREETING")');
    expect(read('services/billing-api/requirements.txt')).toContain('pydantic-settings>=2.6,<3');
    expect(read('services/billing-api/app/main.py')).toContain('app.state.settings = load_settings()');
    expect(read('services/billing-api/app/main.py')).toContain('lifespan=lifespan)');
  });

  it('is left out for a service without variables', () => {
    expect(read('services/graph-api/app/config.py')).toBeUndefined();
    expect(read('services/graph-api/app/main.py')).not.toContain('load_settings');
  });

  it('gives a reserved word or a builtin as key a trailing underscore', () => {
    expect(renderConfig(plain('CLASS', 'STR'))).toContain('    class_: str = Field(min_length=1, validation_alias="CLASS")\n    str_: str = Field(');
  });

  it('keeps pydantic names free and numbers keys that lower-case to the same field', () => {
    const config = renderConfig(plain('MODEL_CONFIG', 'MODEL_NAME', 'SETTINGS_CACHED', 'JSON', 'API_KEY', 'API__KEY', 'VALUE_MODEL_NAME'));
    expect(config).toContain('    value_model_config: str = Field(min_length=1, validation_alias="MODEL_CONFIG")');
    expect(config).toContain('    value_model_name: str = Field(min_length=1, validation_alias="MODEL_NAME")');
    expect(config).toContain('    value_settings_cached: str = Field(min_length=1, validation_alias="SETTINGS_CACHED")');
    expect(config).toContain('    value_json: str = Field(min_length=1, validation_alias="JSON")');
    expect(config).toContain('    api_key: str = Field(min_length=1, validation_alias="API_KEY")\n    api_key_2: str = Field(min_length=1, validation_alias="API__KEY")');
    expect(config).toContain('    value_model_name_2: str = Field(min_length=1, validation_alias="VALUE_MODEL_NAME")');
  });

  it('wraps a field whose line would pass the line length, as ruff format does', () => {
    const key = `A${'_LONG'.repeat(10)}`;
    expect(renderConfig([{ key, secret: true }])).toContain(`: str = Field(\n        min_length=1, validation_alias="${key}", repr=False\n    )\n`);
    const longer = `A${'_LONG'.repeat(24)}`;
    expect(renderConfig([{ key: longer, secret: true }])).toContain(`: str = Field(\n        min_length=1,\n        validation_alias="${longer}",\n        repr=False,\n    )\n`);
  });
});

describe('collectSettings', () => {
  const spec = (kinds: (string | undefined)[]): Spec => ({
    services: {},
    dataTypes: {},
    fields: {},
    enums: {},
    endpoints: {},
    endpointResponseDataTypeAssociations: {},
    variables: Object.fromEntries(kinds.map((kind, index) => [`v${index}`, { name: 'token', ...(kind === undefined ? {} : { kind }) }])),
    variableServiceAssociations: {
      ...Object.fromEntries(kinds.map((_, index) => [`a${index}`, { serviceId: 'svc', variableId: `v${index}` }])),
      other: { serviceId: 'elsewhere', variableId: 'v0' },
      gone: { serviceId: 'svc', variableId: 'v-missing' },
    },
  });

  it('marks a key secret when any of its variables is a secret or a file', () => {
    expect(collectSettings(spec(['plaintext', 'file']), 'svc')).toEqual([{ key: 'TOKEN', secret: true }]);
    expect(collectSettings(spec(['secret', 'plaintext']), 'svc')).toEqual([{ key: 'TOKEN', secret: true }]);
    expect(collectSettings(spec([undefined]), 'svc')).toEqual([{ key: 'TOKEN', secret: false }]);
    expect(collectSettings(spec([]), 'svc')).toEqual([]);
  });
});

// Runs the generated module with the real interpreter and pydantic-settings.
describe('app/config.py, run by python3', () => {
  const root = mkdtempSync(join(tmpdir(), 'fastapi-config-'));
  const secrets = join(root, 'secrets');
  const reserved = ['MODEL_CONFIG', 'MODEL_NAME', 'SETTINGS_CACHED', 'SETTINGS_CUSTOMISE_SOURCES', 'JSON', 'COPY', 'STR', 'API__KEY'];
  mkdirSync(join(root, 'app'), { recursive: true });
  mkdirSync(join(root, 'other'), { recursive: true });
  mkdirSync(secrets);
  writeFileSync(join(root, 'app/__init__.py'), '');
  writeFileSync(join(root, 'app/config.py'), renderConfig([{ key: 'API_KEY', secret: true }, ...plain('GREETING')]));
  writeFileSync(join(root, 'other/__init__.py'), '');
  writeFileSync(join(root, 'other/config.py'), renderConfig([...plain('API_KEY', ...reserved), { key: `A${'_LONG'.repeat(24)}`, secret: true }, { key: `B${'_LONG'.repeat(10)}`, secret: false }]));
  writeFileSync(join(secrets, 'API_KEY'), 'from-file\n');
  writeFileSync(join(secrets, 'GREETING'), 'ignored');
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const python = findPython(['pydantic-settings'], ['pydantic_settings']);
  const run = (env: Record<string, string>, code = 'from app.config import load_settings; s = load_settings(); print(s.api_key, s.greeting)') => {
    const result = Bun.spawnSync([...python, '-W', 'error', '-c', code], {
      cwd: root,
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...env },
    });
    return { code: result.exitCode, out: result.stdout.toString().trim(), err: result.stderr.toString() };
  };

  it('fills a missing variable from SECRETS_DIR and keeps a set one', () => {
    expect(run({ SECRETS_DIR: secrets, GREETING: 'hello' })).toMatchObject({ code: 0, out: 'from-file hello' });
  });

  it('takes the file when the variable is set but empty', () => {
    expect(run({ SECRETS_DIR: secrets, API_KEY: '', GREETING: 'hello' })).toMatchObject({ code: 0, out: 'from-file hello' });
  });

  it('names every missing variable instead of starting without it', () => {
    const result = run({});
    expect(result.code).toBe(1);
    expect(result.err).toContain('Missing or empty environment variables: API_KEY, GREETING');
  });

  it('leaves a secret out of repr and hides inputs in validation errors', () => {
    const result = run({ API_KEY: 'top-secret', GREETING: 'hello' }, 'from app.config import Settings, load_settings; print(repr(load_settings())); print(Settings.model_config["hide_input_in_errors"])');
    expect(result).toMatchObject({ code: 0, out: "Settings(greeting='hello')\nTrue" });
  });

  it('loads pydantic-reserved, builtin and colliding keys without an error or warning', () => {
    const env = Object.fromEntries(['API_KEY', ...reserved, `A${'_LONG'.repeat(24)}`, `B${'_LONG'.repeat(10)}`].map((key) => [key, `v-${key}`]));
    const result = run(env, 'from other.config import load_settings; s = load_settings(); print(s.value_model_config, s.value_settings_customise_sources, s.str_, s.api_key_2)');
    expect(result).toMatchObject({ code: 0, out: 'v-MODEL_CONFIG v-SETTINGS_CUSTOMISE_SOURCES v-STR v-API__KEY', err: '' });
  });

  it('passes ruff check and ruff format --check', () => {
    expect(runRuff(join(root, 'app/config.py'))).toBe('clean');
    expect(runRuff(join(root, 'other/config.py'))).toBe('clean');
  });
});
