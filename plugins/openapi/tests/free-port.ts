import { createServer } from 'node:net';

const canListen = (port: number, host?: string): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = createServer().once('error', () => resolve(false));
    probe.listen({ port, host }, () => probe.close(() => resolve(true)));
  });

/** A free port below the ones a system hands out by itself: one of those may go to another program before the app under test takes it. */
export async function findFreePort(): Promise<number> {
  for (;;) {
    const port = 20_000 + Math.floor(Math.random() * 10_000);
    if ((await canListen(port)) && (await canListen(port, '127.0.0.1'))) return port;
  }
}
