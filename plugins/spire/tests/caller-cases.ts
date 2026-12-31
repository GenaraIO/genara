import { join } from 'node:path';
import { findFreePort } from './free-port';
import { Authority, callApp } from './running-app';

const ISSUER = 'https://id.example.com';
export const SPACE = 'spiffe://example.org/ns/shop/sa/';

/** Routes of `orders` in the access fixture of genara/nestjs: signed in, admin, billing, nobody. */
const ROUTES = ['GET /orders', 'DELETE /orders/1', 'PUT /orders/1/paid', 'GET /orders/unused'];
const NOBODY = [401, 401, 401, 401];
const BILLING = [200, 403, 200, 403];
const ADMIN = [200, 200, 403, 403];
const SIGNED_IN = [200, 403, 403, 403];

const USER = { sub: 'alice', roles: ['admin'] };
const CLAIMS = {
  user: USER,
  'user through billing': { ...USER, act: { sub: `${SPACE}billing-service` } },
  'user through billing by its plain name': { ...USER, act: { sub: 'billing-service' } },
  'user through the front door': { ...USER, act: { sub: `${SPACE}edge-proxy` } },
  billing: { sub: 'billing-service', client_id: 'billing-service' },
  'billing elsewhere': { ...USER, act: { sub: 'spiffe://example.org/ns/other/sa/billing-service' } },
};
type Token = keyof typeof CLAIMS;

/** What every framework answers on ROUTES, by the certificate of the connection and the token. */
export const CALLERS: [certificate: string | undefined, token: Token | undefined, statuses: number[]][] = [
  [undefined, undefined, NOBODY],
  ['billing-service', undefined, BILLING],
  ['catalog', undefined, SIGNED_IN],
  ['edge-proxy', undefined, NOBODY],
  ['elsewhere', undefined, NOBODY],
  ['two-names', undefined, NOBODY],
  [undefined, 'user', ADMIN],
  // The token says nothing of a service, so the one that sends it adds no right of its own.
  ['billing-service', 'user', ADMIN],
  ['billing-service', 'user through billing', BILLING],
  ['billing-service', 'user through billing by its plain name', BILLING],
  ['billing-service', 'billing', BILLING],
  ['edge-proxy', 'user through the front door', ADMIN],
  ['elsewhere', 'billing elsewhere', SIGNED_IN],
  ...[undefined, 'catalog', 'edge-proxy', 'elsewhere', 'two-names'].flatMap((thief) =>
    (['user through billing', 'user through billing by its plain name', 'billing'] as const).map((token): [string | undefined, Token, number[]] => [thief, token, NOBODY]),
  ),
  [undefined, 'user through the front door', NOBODY],
  ['billing-service', 'user through the front door', NOBODY],
  ['billing-service', 'billing elsewhere', NOBODY],
];

/** Programs with certificates and an issuer that wants to see one; `host` is its name for the app. */
export class Cluster {
  readonly authority = new Authority();
  readonly #folders: Record<string, string> = {};
  readonly #tokens: Partial<Record<Token, string>> = {};
  #issuer: Bun.Subprocess | undefined;
  #port = 0;
  #host = 'localhost';
  env: Record<string, string> = {};

  async start(host = 'localhost'): Promise<void> {
    this.#host = host;
    for (const name of ['issuer', 'orders', 'billing-service', 'catalog', 'edge-proxy']) this.issue(name);
    this.#folders['elsewhere'] = this.authority.issue('elsewhere', ['URI:spiffe://example.org/ns/other/sa/billing-service']);
    this.#folders['two-names'] = this.authority.issue('two-names', [`URI:${SPACE}billing-service`, `URI:${SPACE}orders`]);
    const port = (this.#port = await findFreePort());
    const log = this.#findLog();
    this.#issuer = Bun.spawn(['node', join(import.meta.dir, 'issuer.mjs'), this.find('issuer'), String(port), ISSUER, 'edge-proxy'], { stdout: Bun.file(log), stderr: 'inherit' });
    for (let i = 0; i < 100 && !(await Bun.file(log).text().catch(() => '')).includes('ready'); i++) await Bun.sleep(50);
    this.env = { AUTH_ISSUER: ISSUER, AUTH_JWKS_URL: `https://${host}:${port}/jwks`, AUTH_TOKEN_URL: `https://${host}:${port}/token` };
    for (const [name, claims] of Object.entries(CLAIMS)) this.#tokens[name as Token] = await this.sign('orders', claims);
  }

  issue(name: string): string {
    return (this.#folders[name] = this.authority.issue(name, [`URI:${SPACE}${name}`, ...new Set(['DNS:localhost', `DNS:${this.#host}`])]));
  }

  find(name: string): string {
    return this.#folders[name]!;
  }

  /** The status of every route, by route. */
  async readStatuses(base: string, certificate: string | undefined, token: Token | undefined): Promise<Record<string, number>> {
    const options = { folder: certificate && this.find(certificate), token: token && this.#tokens[token] };
    const statuses = await Promise.all(
      ROUTES.map(async (route) => {
        const [method, path] = route.split(' ') as [string, string];
        return (await callApp(`${base}${path}`, this.authority, { ...options, method })).status;
      }),
    );
    return nameStatuses(statuses);
  }

  readSerial = async (base: string): Promise<string> => (await callApp(`${base}/products`, this.authority)).serial;

  /** Waits for a server that shows another certificate than the one with this serial number. */
  async awaitRenewal(base: string, serial: string): Promise<string> {
    let renewed = serial;
    for (let i = 0; i < 100 && renewed === serial; i++) {
      await Bun.sleep(100);
      renewed = await this.readSerial(base);
    }
    return renewed;
  }

  stop(): void {
    this.#issuer?.kill();
    this.authority.remove();
  }

  /** What the issuer was asked for tokens. */
  readGrants = async (): Promise<Record<string, unknown>[]> => (await Bun.file(this.#findLog()).text()).split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line) as Record<string, unknown>);

  /** A token of the issuer with any claims. */
  async sign(audience: string, claims: Record<string, unknown>): Promise<string> {
    const script = `const { request } = require('node:https'); const { readFileSync } = require('node:fs'); const [, folder, url, body] = process.argv; const read = (file) => readFileSync(folder + '/' + file);
request(url, { method: 'POST', cert: read('fullchain.pem'), key: read('privkey.pem'), ca: read('bundle.pem') }, (answer) => answer.pipe(process.stdout)).end(body);`;
    const child = Bun.spawn(['node', '-e', script, this.find('edge-proxy'), `https://localhost:${this.#port}/sign`, JSON.stringify({ audience, claims })], { stdout: 'pipe' });
    return ((await new Response(child.stdout).json()) as { token: string }).token;
  }

  #findLog = (): string => join(this.authority.folder, 'issuer.log');
}

export const nameStatuses = (statuses: number[]): Record<string, number> => Object.fromEntries(ROUTES.map((route, index) => [route, statuses[index]!]));
export const nameCase = (certificate: string | undefined, token: string | undefined): string => `certificate: ${certificate ?? 'none'}, token: ${token ?? 'none'}`;
