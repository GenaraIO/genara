import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Issuer } from './access-cases';

/** A door before the issuer: it is away, or it answers late and with only some of the keys, and it counts how often they are loaded. */
export type Door = { isAway: boolean; ids: string[]; loads: number; env: Issuer['env']; stop(): void };

export async function startDoor(issuer: Issuer, host = 'localhost'): Promise<Door> {
  const server = createServer((_request, response) => {
    if (door.isAway) return void response.destroy();
    door.loads++;
    // The issuer runs in this process, also where the app reaches it by another name.
    void fetch(issuer.env.AUTH_JWKS_URL.replace(host, 'localhost')).then(async (answer) => {
      const { keys } = (await answer.json()) as { keys: { kid: string }[] };
      await Bun.sleep(300);
      response.setHeader('content-type', 'application/json').end(JSON.stringify({ keys: keys.filter(({ kid }) => door.ids.includes(kid)) }));
    });
  });
  await new Promise<void>((resolve) => void server.listen(0, resolve));
  const env = { ...issuer.env, AUTH_JWKS_URL: `http://${host}:${(server.address() as AddressInfo).port}/jwks` };
  const door: Door = { isAway: false, ids: ['k1', 'k2'], loads: 0, env, stop: () => void server.close() };
  return door;
}

/** The status of a call to a route any signed-in caller may call. */
export const callApp = async (base: string, token: string | undefined): Promise<number> =>
  (await fetch(`${base}/orders`, { headers: { authorization: `Bearer ${token}` } })).status;

/** The different statuses 20 requests get that arrive together. */
export const callTogether = async (base: string, token: string | undefined): Promise<number[]> => [
  ...new Set(await Promise.all(Array.from({ length: 20 }, () => callApp(base, token)))),
];
