import { mergeConfig, type PluginContext } from '@genara-io/plugin-sdk';
import type { ProjectSpecification } from '@genara-io/model';

export const PLUGIN_ID = 'genara/postgresql';

export type PostgresPin = {
  /** The server the CI check runs, with psql and pg_isready inside. */
  check: string;
  /** The base of the migrate image and the apk package of its psql, same minor as the server. */
  base: string;
  client: string;
};

// Digests read from the registries on 2026-12-10; apk versions from the APKINDEX of dl-cdn.alpinelinux.org on 2026-12-10.
const ALPINE_3_22 = 'alpine:3.22.8@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f';
// Alpine 3.25 is the first with postgresql19-client; it no longer carries 15 and 16.
const ALPINE_3_25 = 'alpine:3.25.0@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc';

export const POSTGRES_VERSIONS: Record<string, PostgresPin> = {
  '15.20': {
    check: 'postgres:15.20-alpine@sha256:4d19eae3dfa404d597863062ea78fcf2874839e43ea13b5e04716d57aa081c2c',
    base: ALPINE_3_22,
    client: 'postgresql15-client=15.20-r0',
  },
  '16.16': {
    check: 'postgres:16.16-alpine@sha256:a0aa83bb6b608d6d3471e79745b6be0fd25f09d1ae6a2ad87bb4b0074816ffbf',
    base: ALPINE_3_22,
    client: 'postgresql16-client=16.16-r0',
  },
  '17.12': {
    check: 'postgres:17.12-alpine@sha256:cc4e2396139bef278ab10859a6c70354cdf388d845381a01ca0aadce12f104c0',
    base: ALPINE_3_22,
    client: 'postgresql17-client=17.12-r0',
  },
  '18.7': {
    check: 'postgres:18.7-alpine@sha256:4239b4eefbca93fc6c8acc998198c6fdccfdf74d1c05f4aebf882998bdc01411',
    base: ALPINE_3_25,
    client: 'postgresql18-client=18.7-r1',
  },
  '19.0': {
    check: 'postgres:19.0-alpine@sha256:5486f5ec5895b1865a92723024e364ed90d09f3def5380251a0523df50608baa',
    base: ALPINE_3_25,
    client: 'postgresql19-client=19.0-r1',
  },
};

export const DEFAULT_VERSION = '17.12';

/** The version an option value names; anything the manifest does not offer falls back to the default. */
export const pickVersion = (value: unknown): string => (typeof value === 'string' && value in POSTGRES_VERSIONS ? value : DEFAULT_VERSION);

const DEFAULT_PIN: PostgresPin = POSTGRES_VERSIONS[DEFAULT_VERSION] as PostgresPin;

/** The images and the psql package of a version. */
export const readPin = (version: string): PostgresPin => POSTGRES_VERSIONS[pickVersion(version)] ?? DEFAULT_PIN;

export const readMajor = (version: string): string => version.split('.')[0] ?? version;

type SpecReference = { id: string; configuration?: unknown };

/** The version this plugin was configured with in a spec: the one rendered last, or the current one. */
export function readSpecVersion(ctx: Pick<PluginContext, 'plugins'>, spec: Pick<ProjectSpecification, 'plugins'>): string {
  const info = ctx.plugins.get(PLUGIN_ID);
  if (!info) return DEFAULT_VERSION;
  const reference = ((spec.plugins ?? []) as SpecReference[]).find((entry) => entry.id === PLUGIN_ID || entry.id === info.artifactId);
  return pickVersion(mergeConfig(info.manifest, reference?.configuration as never).options.version);
}
