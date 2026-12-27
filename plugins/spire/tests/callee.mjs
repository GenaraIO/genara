/* global Buffer, console, process */
// The service the apps call: it lets in whoever shows a certificate of SPIRE and logs who called with which token. Run by Node.
import { createServer } from 'node:https';
import { readFileSync } from 'node:fs';

const [, , folder, port, authority] = process.argv;
const read = (file) => readFileSync(`${folder}/${file}`);

createServer({ cert: read('fullchain.pem'), key: read('privkey.pem'), ca: readFileSync(authority), requestCert: true, rejectUnauthorized: true }, (request, response) => {
  const { subjectaltname, serialNumber } = request.socket.getPeerCertificate();
  const names = subjectaltname.split(', ').filter((name) => name.startsWith('URI:'));
  const token = request.headers.authorization?.split('.')[1];
  const claims = token && JSON.parse(Buffer.from(token, 'base64url').toString());
  console.log(JSON.stringify({ route: `${request.method} ${request.url}`, certificate: names.join().split('/').pop(), serial: serialNumber, hasToken: request.headers.authorization !== undefined, ...(claims && { user: claims.sub, service: claims.act?.sub }) }));
  // Each call on a connection of its own, so each one shows a certificate.
  response.setHeader('connection', 'close');
  if (request.method === 'DELETE') return response.writeHead(204).end();
  response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ orderId: request.url.split('/').pop(), sentAt: '2026-01-02T00:00:00.000Z' }));
}).listen(Number(port), () => console.log('ready'));
