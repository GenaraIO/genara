// A plugin has two names: the path (genara/zod) the UI shows and the pin (<namespaceId>/<name>) the backend stores.
// The catalog row carries both; the maps below are filled whenever the catalog is read.
const pinByPath = new Map<string, string>();
const pathByPin = new Map<string, string>();

export const rememberPluginId = (path: string, pin: string): void => {
  pinByPath.set(path, pin);
  pathByPin.set(pin, path);
};

/** The pin of a path; a path whose catalog row was never read, and a pin itself, come back unchanged. */
export const pinOf = (pluginId: string): string => pinByPath.get(pluginId) ?? pluginId;

/** The path of a pin; a pin whose catalog row was never read comes back unchanged. */
export const pathOf = (pin: string): string => pathByPin.get(pin) ?? pin;

export const hasPluginIds = (): boolean => pathByPin.size > 0;
