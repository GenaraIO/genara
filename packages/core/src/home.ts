import { homedir } from 'node:os';
import path from 'node:path';

/** The folder for plugin cache and trust list; GENARA_HOME overrides ~/.genara. */
export const getGenaraHome = (): string => process.env.GENARA_HOME ?? path.join(homedir(), '.genara');

export const getPluginCacheDir = (): string => path.join(getGenaraHome(), 'plugins');
