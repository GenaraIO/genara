import { describe, expect, it } from 'bun:test';
import { createServer } from 'node:net';
import { choosePort, isGenaraStudio, isPortFree } from '../src/extension';

const taken = (ports: number[]) => async (_host: string, port: number) => !ports.includes(port);

describe('the port of genara studio', () => {
  it('starts on a free port', async () => {
    expect(await choosePort('127.0.0.1', '3000', false, { free: taken([]), studio: async () => false })).toEqual({ port: '3000' });
  });

  it('opens a Genara Studio that runs there already instead of starting a second', async () => {
    expect(await choosePort('127.0.0.1', '3000', false, { free: taken([3000]), studio: async () => true })).toEqual({ port: '3000', running: 'http://127.0.0.1:3000' });
  });

  it('takes the next free port when another program has it', async () => {
    expect(await choosePort('127.0.0.1', '3000', false, { free: taken([3000, 3001]), studio: async () => false })).toEqual({ port: '3002', moved: '3000' });
  });

  it('refuses a taken port named with --port', async () => {
    await expect(choosePort('127.0.0.1', '4871', true, { free: taken([4871]), studio: async () => false })).rejects.toMatchObject({ code: 'usage', message: 'port 4871 is taken by another program' });
  });

  it('sees a real listener, and that it is no Genara Studio', async () => {
    const server = createServer().listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const port = (server.address() as { port: number }).port;
    expect(await isPortFree('127.0.0.1', port)).toBe(false);
    expect(await isGenaraStudio(`http://127.0.0.1:${port}`)).toBe(false);
    server.close();
  });
});
