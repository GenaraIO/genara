import type { LanguageProfile } from '../core/profile.js';
import { GO } from './go/index.js';
import { PYTHON } from './python/index.js';
import { TYPESCRIPT } from './typescript/index.js';

export * from './typescript/index.js';
export * from './python/index.js';
export * from './go/index.js';

/** Every language the SDK renders out of the box. A plugin adds selectors, never a profile. */
export const LANGUAGE_PROFILES: Record<string, LanguageProfile> = {
  [TYPESCRIPT.id]: TYPESCRIPT,
  [PYTHON.id]: PYTHON,
  [GO.id]: GO,
};

/** What a declaration renders as when it names no language — the host's historical default. */
export const DEFAULT_LANGUAGE: string = TYPESCRIPT.id;

export const languageProfile = (id: string | undefined): LanguageProfile | undefined =>
  LANGUAGE_PROFILES[id ?? DEFAULT_LANGUAGE];
