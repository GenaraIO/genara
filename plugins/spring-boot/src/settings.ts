import { buildComponentName, buildKebabName, formatStringLiteral } from './java';

/** One variable of a service; one that is secret stays out of every text the settings are written to. */
export type Setting = { key: string; isSecret: boolean };

type NamedSetting = Setting & { component: string };

// The mark buildComponentName sets behind a word Java keeps for itself; no property may end that way.
const RESERVED_MARK = /_$/;

/** A component per variable. Spring reads "ab" and "a-b" as one property, so names that differ in that only get a number. */
function nameSettings(settings: Setting[]): NamedSetting[] {
  const taken = new Set<string>();
  return settings.map((setting) => {
    const base = buildComponentName(setting.key.toLowerCase()).replace(RESERVED_MARK, 'Value');
    let component = base;
    for (let count = 2; taken.has(component.toLowerCase()); count++) component = `${base}No${count}`;
    taken.add(component.toLowerCase());
    return { ...setting, component };
  });
}

/** The block `app:` of application.yml. Spring takes a placeholder without a value as it stands, so each one is empty by default and refused below. */
export const buildSettingLines = (settings: Setting[]): string[] =>
  settings.length === 0 ? [] : ['app:', ...nameSettings(settings).map(({ key, component }) => `  ${buildKebabName(component)}: \${${key}:}`)];

/** `config/Settings.java`: the variables of the service, checked before it takes a request. */
export function renderSettings(settings: Setting[], packageName: string): string {
  const named = nameSettings(settings);
  const components = named.map(({ key, component }) => `    @NotBlank(message = ${formatStringLiteral(`${key} is not set`)}) String ${component}`);
  const hidden = named.map(({ component, isSecret }) => (isSecret ? `${component}=(secret)` : `${component}=" + ${component} + "`)).join(', ');
  // An empty text at the end, left where the last value is not secret.
  const text = `"Settings[${hidden}]"`.replaceAll(' + "" + ', ' + ');
  const hasSecret = settings.some(({ isSecret }) => isSecret);
  return `package ${packageName}.config;

import jakarta.validation.constraints.NotBlank;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/** The variables of this service. It does not start without them; a class takes them in its constructor. */
@Validated
@ConfigurationProperties("app")
public record Settings(
${components.join(',\n')}) {${hasSecret ? `

  /** Without the secrets, so none of them ends up in a log. */
  @Override
  public String toString() {
    return ${text};
  }
` : ''}}
`;
}
