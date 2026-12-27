import { HELPERS } from '@genara-io/plugin-sdk';
import { formatPythonString, PYTHON, wrapPythonCall } from '@genara-io/plugin-sdk/declaration';
import type { Spec } from './spec';

/** One environment key of the service; a secret or file variable stays out of `repr(settings)`. */
export type Setting = { key: string; secret: boolean };

/** The service's variables and `more` keys as environment keys, each once, sorted; a key is secret if any of its variables is. */
export function collectSettings(spec: Spec, serviceId: string, more: string[] = []): Setting[] {
  const secrets = new Map<string, boolean>(more.map((key) => [key, false]));
  for (const association of Object.values(spec.variableServiceAssociations)) {
    const variable = association.serviceId === serviceId ? spec.variables[association.variableId] : undefined;
    if (variable === undefined) continue;
    const key = HELPERS.constant(variable.name);
    secrets.set(key, secrets.get(key) === true || variable.kind === 'secret' || variable.kind === 'file');
  }
  return [...secrets.keys()].sort().map((key) => ({ key, secret: secrets.get(key)! }));
}

/** pydantic-settings, `>=2.6` for `env_ignore_empty` on the Alpine 3.22 package the plugin tests use. */
export const SETTINGS_REQUIREMENT = 'pydantic-settings>=2.6,<3';

// pydantic owns `model_*` (model_config breaks the class) and BaseSettings its `settings_*` methods.
const RESERVED_PREFIXES = ['model_', 'settings_'];
// Pydantic v1 methods BaseSettings still carries; a field of that name shadows one (measured on pydantic 2.14).
const RESERVED_NAMES = new Set(['construct', 'copy', 'from_orm', 'json', 'parse_file', 'parse_obj', 'parse_raw', 'schema', 'schema_json', 'update_forward_refs', 'validate']);

/** The attribute for `key`: snake case, clear of pydantic's names, and once per class. */
function buildFieldName(key: string, taken: Set<string>): string {
  const name = PYTHON.variableName(key.toLowerCase(), 'value');
  const reserved = RESERVED_NAMES.has(name) || RESERVED_PREFIXES.some((prefix) => name.startsWith(prefix));
  return PYTHON.uniqueName(reserved ? `value_${name}` : name, taken);
}

/**
 * `app/config.py` on pydantic-settings: every variable from the environment, or from SECRETS_DIR/<KEY>
 * when a delivery plugin mounts secrets as files. A file fills an empty variable, never overrides a set one.
 */
export function renderConfig(settings: readonly Setting[]): string {
  const taken = new Set<string>();
  const fields = settings.map(({ key, secret }) => {
    const args = ['min_length=1', `validation_alias=${formatPythonString(key)}`, ...(secret ? ['repr=False'] : [])];
    return wrapPythonCall('    ', `${buildFieldName(key, taken)}: str = Field(`, args, ')');
  });
  // hide_input_in_errors: a ValidationError, kept as the RuntimeError's __context__, would carry the values.
  const options = ['case_sensitive=True', 'env_ignore_empty=True', 'extra="ignore"', 'hide_input_in_errors=True'];
  return `import os

from pydantic import Field, ValidationError
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
${wrapPythonCall('    ', 'model_config = SettingsConfigDict(', options, ')')}

${fields.join('\n')}


def load_settings() -> Settings:
    """Read every variable; a delivery plugin may mount secrets as files under SECRETS_DIR."""
    try:
        return Settings(_secrets_dir=os.environ.get("SECRETS_DIR") or None)
    except ValidationError as error:
        missing = sorted(str(issue["loc"][0]) for issue in error.errors())
        raise RuntimeError(f"Missing or empty environment variables: {', '.join(missing)}") from None
`;
}
