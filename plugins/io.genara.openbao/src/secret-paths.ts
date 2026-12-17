import type { Graph } from '@genara-io/plugin-sdk';

/** Where one secret of a service lives when it is not the generated `backend/<service>` entry. */
export type SecretPath = { remoteKey: string; remoteProperty: string };
/** By service name, then env var name. */
export type SecretPaths = Record<string, Record<string, SecretPath>>;

// `<service>.<ENV_NAME>=<kv path>` with an optional `#<property>`: lowercase service, upper-case env name, a path without a leading slash.
const ENTRY = /^([a-z][a-z0-9-]*)\.([A-Z][A-Z0-9_]*)=([A-Za-z0-9_][A-Za-z0-9_./-]*)(?:#([A-Za-z0-9_][A-Za-z0-9_.-]*))?$/;
// Two slashes in a row or a dot segment: a path that means something else than it says.
const ODD_PATH = /\/\/|(^|\/)\.\.?(\/|$)/;

/** The entries of the option `secretPaths`, checked against the services and secrets of the graph. */
export function parseSecretPaths(entries: string[], graph: Graph): SecretPaths {
  const paths: SecretPaths = {};
  for (const entry of entries) {
    const match = ENTRY.exec(entry);
    if (match === null) {
      throw new Error(`secretPaths entry ${JSON.stringify(entry)} — write <service>.<ENV_NAME>=<kv path>[#<property>], e.g. auth-service.OIDC_CLIENT_SECRET=oidc-clients/auth-service#clientSecret`);
    }
    const [, service, env, remoteKey, property] = match as unknown as [string, string, string, string, string | undefined];
    if (ODD_PATH.test(remoteKey)) throw new Error(`secretPaths ${service}.${env}: the path ${JSON.stringify(remoteKey)} has an empty or dot segment`);
    const workload = graph.workloads.find((each) => each.name === service);
    if (!workload) throw new Error(`secretPaths ${service}.${env}: ${service} is not a service of the project: ${graph.workloads.map((each) => each.name).join(', ')}`);
    if (!workload.secrets.includes(env)) {
      throw new Error(`secretPaths ${service}.${env}: ${env} is not a secret of ${service}; its secrets are ${workload.secrets.join(', ') || 'none'}`);
    }
    if (paths[service]?.[env]) throw new Error(`secretPaths names ${service}.${env} twice`);
    paths[service] = { ...paths[service], [env]: { remoteKey, remoteProperty: property ?? env } };
  }
  return paths;
}

/** The KV paths a service may read besides its own, sorted and without repeats. */
export const listReadPaths = (paths: SecretPaths, service: string): string[] =>
  [...new Set(Object.values(paths[service] ?? {}).map((entry) => entry.remoteKey))].sort();
