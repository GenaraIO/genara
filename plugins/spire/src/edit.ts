import type { PluginContext } from '@genara-io/plugin-sdk';

export type Edit = [from: string, to: string];

/** An app of a project as the support of one framework sees it; `frontDoor` is the name Envoy runs under. */
export type App = { name: string; dir: string; frontDoor: string | undefined };

/** Replaces texts another plugin is known to write; a missing one stops the render, since the app would run without the check. */
export function replaceTexts(path: string, source: string, edits: Edit[]): string {
  return edits.reduce((text, [from, to]) => {
    if (text.split(from).length !== 2) throw new Error(`${path}: expected once: ${from.trim().split('\n')[0]}`);
    return text.replace(from, () => to);
  }, source);
}

export async function editFile(ctx: PluginContext, path: string, edits: Edit[]): Promise<void> {
  const source = await ctx.workspace.read(path);
  if (source === null) throw new Error(`${path} is missing`);
  await ctx.workspace.write(path, replaceTexts(path, source, edits));
}

/** Says in .env-example that a machine without SPIRE needs the switch; `needless` are variables the certificate replaces. */
export async function writeSwitch(ctx: PluginContext, app: App, needless: string[] = []): Promise<void> {
  const path = `${app.dir}/.env-example`;
  const source = (await ctx.workspace.read(path)) ?? '';
  // An entry of .env-example: its comment lines and the line with the empty value a variable has that the model lacks.
  const buildEntry = (name: string): RegExp => new RegExp(`(?:^#.*\\n)+${name}=\\n\\n?`, 'm');
  const kept = needless.reduce((text, name) => text.replace(buildEntry(name), ''), source).trimEnd();
  await ctx.workspace.write(path, `${kept}${kept === '' ? '' : '\n\n'}# This machine has no SPIRE. Without this line the app asks for its certificate and serves HTTPS.\nSPIFFE_MTLS=off\n`);
}

/** The section every README of an app gets; `lines` say what is particular to the framework. */
export const describeIdentity = (lines: string[]): string => `
## Identity

SPIRE gives the pod of this app a certificate that names it, \`spiffe://<trust domain>/ns/<namespace>/sa/<app>\`, and renews it
every hour or sooner. The app reads it from \`SPIFFE_CERT_DIR\`, \`/certs/spiffe\` without it:

${lines.map((line) => `- ${line}`).join('\n')}

On a machine without SPIRE set \`SPIFFE_MTLS=off\`: plain HTTP, and services cannot prove who they are.
`;

/** What the check of the callers does with a certificate, for the README. */
export const describeCallers = (frontDoor: string | undefined): string[] => [
  'It knows a calling service by the name in its certificate. A service without a user needs no token.',
  'A token with `act` counts only on a connection with the certificate of the service `act` names, as SPIFFE ID or as plain name.',
  ...(frontDoor === undefined ? [] : [`\`${frontDoor}\` in \`act\` is the front door: the call counts as one of the user.`]),
];
