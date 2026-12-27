/* global Buffer, URLSearchParams, console, process */
// An issuer that knows its clients by their certificate, as RFC 8705 has it. Run by Node; the test reads its log.
import { createServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { exportJWK, generateKeyPair, jwtVerify, SignJWT } from 'jose';

const [, , folder, port, issuer, frontDoor] = process.argv;
const { publicKey, privateKey } = await generateKeyPair('ES256');
const key = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
const sign = (audience, claims) =>
  new SignJWT({ iss: issuer, aud: audience, ...claims }).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setIssuedAt().setExpirationTime('5m').sign(privateKey);
const read = (file) => readFileSync(`${folder}/${file}`);

createServer({ cert: read('fullchain.pem'), key: read('privkey.pem'), ca: read('bundle.pem'), requestCert: true, rejectUnauthorized: true }, async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString();
  const answer = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  if (request.url === '/jwks') return answer(200, { keys: [key] });
  // For the test: a token with any claims.
  if (request.url === '/sign') {
    const { audience, claims } = JSON.parse(text);
    return answer(200, { token: await sign(audience, claims) });
  }
  const actor = request.socket.getPeerCertificate().subjectaltname.split(', ').find((name) => name.startsWith('URI:')).slice(4);
  const form = new URLSearchParams(text);
  console.log(JSON.stringify({ actor, client: form.get('client_id'), grant: form.get('grant_type').split(':').pop(), audience: form.get('audience'), hasSecret: form.has('client_secret') || request.headers.authorization !== undefined }));
  const { payload } = await jwtVerify(form.get('subject_token'), publicKey, { issuer, audience: actor.split('/').pop() });
  answer(200, { access_token: await sign(form.get('audience'), { sub: payload.sub, act: { sub: actor } }), token_type: 'Bearer', expires_in: 300 });
}).listen(Number(port), () => console.log(`ready ${frontDoor}`));
