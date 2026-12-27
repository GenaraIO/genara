import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT, UnsecuredJWT } from 'jose';

/** The routes of `orders` in access-fixture.ts: public, signed in, admin, billing, admin or billing, nobody, tool only. */
export const ROUTES = ['GET /products', 'GET /orders', 'DELETE /orders/1', 'PUT /orders/1/paid', 'GET /orders/export', 'GET /orders/unused', 'PUT /orders/hook'];
const REFUSED = [200, 401, 401, 401, 401, 401, 401];

/** What every framework answers on ROUTES, by the caller. */
export const CASES: [string, number[]][] = [
  ['none', REFUSED],
  ['user', [200, 200, 403, 403, 403, 403, 403]],
  ['admin', [200, 200, 200, 403, 200, 403, 403]],
  ['admin with an RSA key', [200, 200, 200, 403, 200, 403, 403]],
  ['admin with the type at+jwt', [200, 200, 200, 403, 200, 403, 403]],
  ['billing', [200, 200, 403, 200, 200, 403, 403]],
  ['another service', [200, 200, 403, 403, 403, 403, 403]],
  ['user of billing', [200, 200, 403, 403, 403, 403, 403]],
  ['user named billing', [200, 200, 403, 403, 403, 403, 403]],
  ['roles as text', [200, 200, 403, 403, 403, 403, 403]],
  ['billing for an admin', [200, 200, 403, 200, 200, 403, 403]],
  ['billing by its client id', [200, 200, 403, 200, 200, 403, 403]],
  ['another service for an admin', [200, 200, 403, 403, 403, 403, 403]],
  ['an actor without a name', REFUSED],
  ['expired', REFUSED],
  ['without exp', REFUSED],
  ['without sub', REFUSED],
  ['wrong issuer', REFUSED],
  ['wrong audience', REFUSED],
  ['foreign key', REFUSED],
  ['alg none', REFUSED],
  ['no token at all', REFUSED],
];

export type Issuer = { env: { AUTH_ISSUER: string; AUTH_JWKS_URL: string }; tokens: Record<string, string | undefined>; stop(): void };

/** An identity provider with two keys and a token per case; `host` is its name in the address of the keys. */
export async function startIssuer(host = 'localhost'): Promise<Issuer> {
  const issuer = 'https://id.example.com';
  const [good, rsa, foreign] = await Promise.all([generateKeyPair('ES256'), generateKeyPair('RS256'), generateKeyPair('ES256')]);
  const keys = [
    { ...(await exportJWK(good.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' },
    { ...(await exportJWK(rsa.publicKey)), kid: 'k2', alg: 'RS256', use: 'sig' },
  ];
  const server = createServer((_request, response) => void response.setHeader('content-type', 'application/json').end(JSON.stringify({ keys })));
  await new Promise<void>((resolve) => server.listen(0, resolve));

  type Options = { exp?: string | number | null; key?: CryptoKey; header?: { alg?: string; kid?: string; typ?: string } };
  const sign = (claims: Record<string, unknown>, { exp = '5m', key = good.privateKey, header = {} }: Options = {}): Promise<string> => {
    const token = new SignJWT({ iss: issuer, aud: 'orders', sub: 'u1', ...claims }).setProtectedHeader({ alg: 'ES256', kid: 'k1', ...header }).setIssuedAt();
    return (exp === null ? token : token.setExpirationTime(exp)).sign(key);
  };
  const tokens = {
    none: undefined,
    user: await sign({ roles: ['customer'], client_id: 'shop-app' }),
    admin: await sign({ roles: ['admin'] }),
    'admin with an RSA key': await sign({ roles: ['admin'] }, { key: rsa.privateKey, header: { alg: 'RS256', kid: 'k2' } }),
    'admin with the type at+jwt': await sign({ roles: ['admin'] }, { header: { typ: 'at+jwt' } }),
    billing: await sign({ sub: 'billing-service', client_id: 'billing-service' }),
    'another service': await sign({ sub: 'catalog', client_id: 'catalog' }),
    'user of billing': await sign({ client_id: 'billing-service' }),
    'user named billing': await sign({ sub: 'billing-service', client_id: 'shop-app' }),
    'roles as text': await sign({ roles: 'admin' }),
    'billing for an admin': await sign({ roles: ['admin'], act: { sub: 'billing-service' } }),
    'billing by its client id': await sign({ act: { sub: '9b8c7d6e', client_id: 'billing-service' } }),
    'another service for an admin': await sign({ roles: ['admin'], act: { sub: 'catalog', act: { sub: 'billing-service' } } }),
    'an actor without a name': await sign({ roles: ['admin'], act: {} }),
    expired: await sign({ roles: ['admin'] }, { exp: Math.floor(Date.now() / 1000) - 3600 }),
    'without exp': await sign({ roles: ['admin'] }, { exp: null }),
    'without sub': await sign({ roles: ['admin'], sub: undefined }),
    'wrong issuer': await sign({ roles: ['admin'], iss: 'https://evil.example.com' }),
    'wrong audience': await sign({ roles: ['admin'], aud: 'billing-service' }),
    'foreign key': await sign({ roles: ['admin'] }, { key: foreign.privateKey }),
    'alg none': new UnsecuredJWT({ roles: ['admin'] }).setIssuer(issuer).setAudience('orders').setSubject('u1').setExpirationTime('5m').encode(),
    'no token at all': 'nonsense',
  };
  const { port } = server.address() as AddressInfo;
  return { env: { AUTH_ISSUER: issuer, AUTH_JWKS_URL: `http://${host}:${port}/jwks` }, tokens, stop: () => void server.close() };
}

/** The status of every route for one token, by route. */
export async function readStatuses(base: string, token: string | undefined): Promise<Record<string, number>> {
  const statuses = await Promise.all(
    ROUTES.map(async (route) => {
      const [method, path] = route.split(' ') as [string, string];
      return (await fetch(`${base}${path}`, { method, headers: token === undefined ? {} : { authorization: `Bearer ${token}` } })).status;
    }),
  );
  return nameStatuses(statuses);
}

export const nameStatuses = (statuses: number[]): Record<string, number> => Object.fromEntries(ROUTES.map((route, index) => [route, statuses[index]!]));
