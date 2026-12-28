import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { MemoryStore } from '@genara-io/engine';
import { ep, ev, fn } from '@genara-io/plugin-testing';
import { Authority } from '../../spire/tests/running-app';
import { type Broker, findPort, hasBroker, issueFor, openManager, runDocker, sendRaw, startBroker, startCluster, stopBroker } from './broker';
import { buildSpec, listFlows, type Pairs, type Spec } from './events-spec';

/** A running service: `stop` ends it as Kubernetes does and waits for that. */
export type Running = { base: string; readLog(): string; stop(): Promise<void> };

/** One framework: how its files get code of the test, and how a service in a folder starts. `env` has NATS_URL. */
export type Apps = {
  parent: string;
  render(specData?: Spec): Promise<MemoryStore>;
  fill(path: string, source: string): string;
  start(folder: string, env: Record<string, string>): Promise<Running>;
  /** The host under which an app reaches this machine. */
  host?: string;
  /** How a line looks about an event that failed, and one about an event that cannot be read, if not as a sentence. */
  failed?: RegExp;
  skipped?: RegExp;
};

/** A service as a process of this machine, once it answers. */
export async function startProcess(command: string[], cwd: string, env: Record<string, string>): Promise<Running> {
  const port = findPort();
  const log = `${cwd}-${port}.log`;
  const file = Bun.file(log);
  const app = Bun.spawn(command, { cwd, env: { ...process.env, ...env, PORT: `${port}`, NO_COLOR: '1' }, stdin: 'ignore', stdout: file, stderr: Bun.file(`${log}.err`) });
  const read = (path: string): string => {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return '';
    }
  };
  const readLog = (): string => `${read(log)}\n${read(`${log}.err`)}`;
  const base = `http://127.0.0.1:${port}`;
  // Any answer will do: it comes from the service.
  for (let i = 0; i < 1200 && app.exitCode === null && !(await fetch(base).then(() => true, () => false)); i++) await Bun.sleep(100);
  if (app.exitCode !== null) throw new Error(readLog());
  return {
    base,
    readLog,
    stop: async () => {
      app.kill();
      await app.exited;
    },
  };
}

// The place of an event, then what became of it: "order.placed, stream ORDER, message 4 failed and comes again".
const FAILED = /order\.placed, stream ORDER, message \d+ failed and comes again/;
// The place of an event, a colon and why it cannot be read.
const SKIPPED = / order\.placed, stream ORDER, message \d+: /;

/** What every client has to do against a real NATS. The methods of `audit` print `GOT record <id>`, `GOT again <id>`, `GOT note <text>` and `GOT close`. */
export function testRunningApps(name: string, canRun: boolean, apps: Apps): void {
  describe.skipIf(!hasBroker || !canRun)(`genara/nats for ${name} in running apps`, () => {
    const root = mkdtempSync(join(apps.parent, '.running-app-'));
    let broker: Broker | undefined;
    let shop: Running | undefined;
    let audit: Running | undefined;

    const readLog = (): string => audit!.readLog();
    const listGot = (): string[] => readLog().split('\n').flatMap((line) => (line.startsWith('GOT ') ? [line.slice(4)] : []));
    const waitFor = async (check: () => boolean, seconds = 40): Promise<void> => {
      for (let i = 0; i < seconds * 10 && !check(); i++) await Bun.sleep(100);
      if (!check()) throw new Error(readLog().slice(-8000));
    };
    const start = (service: string): Promise<Running> => apps.start(join(root, 'services', service), { NATS_URL: `nats://${apps.host ?? '127.0.0.1'}:${broker!.port}` });
    const place = (id: string): Promise<boolean> =>
      fetch(`${shop!.base}/orders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, total: 2.5 }) }).then(({ ok }) => ok, () => false);
    const write = (store: MemoryStore): void => {
      for (const path of store.list().filter((entry) => entry.startsWith('services/'))) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), apps.fill(path, store.read(path)!));
      }
    };

    beforeAll(async () => {
      broker = await startBroker();
      write(await apps.render());
      // The sender first: it has to create the stream, and the reader gets what lies in it.
      shop = await start('shop');
    }, 600_000);

    afterAll(async () => {
      await Promise.all([shop?.stop(), audit?.stop()]);
      await stopBroker(broker);
      rmSync(root, { recursive: true, force: true });
    }, 60_000);

    it('carries an event from a route of one app to every method the model connects it with, also to one that starts later', async () => {
      expect(await place('a1')).toBe(true);
      audit = await start('audit');
      // The method that takes the note sends one on, which comes back to this app.
      await waitFor(() => listGot().length === 4);
      expect(listGot().sort()).toEqual(['again a1', 'close', 'note a1', 'record a1']);
      const { streams, consumers } = await openManager(broker!);
      expect((await streams.info('ORDER')).config.subjects).toEqual(['order.noted', 'order.placed']);
      const { config, num_ack_pending, num_pending } = await consumers.info('ORDER', 'audit');
      expect(config.filter_subjects).toEqual(['order.noted', 'order.placed']);
      expect([num_ack_pending, num_pending]).toEqual([0, 0]);
    }, 600_000);

    it('hands over an event again until the method takes it, and others meanwhile', async () => {
      expect(await place('flaky')).toBe(true);
      expect(await place('next')).toBe(true);
      await waitFor(() => listGot().filter((line) => line === 'record flaky').length === 3);
      const got = listGot();
      expect(got.indexOf('again next')).toBeLessThan(got.lastIndexOf('record flaky'));
      expect(readLog()).toMatch(apps.failed ?? FAILED);
    }, 60_000);

    it('leaves out an event that cannot be read, says so without its content, and goes on', async () => {
      const before = readLog().length;
      const bad = ['{"id":"secret words"', '{"id":"secret words","total":"secret words"}', '{"id":"secret words that are too long","total":1}', 'null', '["secret words"]'];
      for (const text of bad) await sendRaw(broker!, 'order.placed', text);
      await sendRaw(broker!, 'order.placed', '{"id":"after","total":3,"new":true}');
      await waitFor(() => listGot().includes('again after'));
      const added = readLog().split('\n').filter((line) => (apps.skipped ?? SKIPPED).test(line));
      expect(added).toHaveLength(bad.length);
      expect(readLog()).not.toContain('secret words');
      expect(readLog().length).toBeGreaterThan(before);
    }, 60_000);

    it('goes on when NATS was away and lost its streams', async () => {
      runDocker(['restart', broker!.container]);
      for (let i = 0; i < 150 && !(await place('back')); i++) await Bun.sleep(200);
      // An idle reader notices within 30 seconds.
      await waitFor(() => listGot().includes('again back'), 50);
    }, 120_000);

    it('finishes the event in work before it ends, and reads it no second time', async () => {
      expect(await place('slow')).toBe(true);
      await waitFor(() => listGot().includes('record slow'));
      await audit!.stop();
      // No order: a framework may call the methods of one event in any.
      const done = ['again slow', 'record slow', 'slow end'];
      expect(listGot().filter((line) => done.includes(line)).sort()).toEqual(done);
      audit = await start('audit');
      expect(await place('last')).toBe(true);
      await waitFor(() => listGot().includes('again last'));
      expect(listGot().join('\n')).not.toContain('slow');
    }, 300_000);

    it('adds an event to a stream that is there already', async () => {
      await shop!.stop();
      const late: Pairs = [[ep('placeOrder'), ev('late')], [ev('late'), fn('record')]];
      write(await apps.render(buildSpec(late, (spec) => {
        spec.events['late'] = { ...spec.events['placed']!, id: 'late', name: 'order.late' };
      })));
      shop = await start('shop');
      expect(await place('late')).toBe(true);
      const { streams } = await openManager(broker!);
      expect((await streams.info('ORDER')).config.subjects!.sort()).toEqual(['order.late', 'order.noted', 'order.placed']);
    }, 300_000);

    it('shows its certificate and does with the accounts of the cluster', async () => {
      await Promise.all([shop!.stop(), audit!.stop()]);
      const authority = new Authority();
      let cluster: Broker | undefined;
      try {
        write(await apps.render());
        cluster = await startCluster(authority, listFlows());
        const startInside = (service: string): Promise<Running> => {
          const folder = join(root, 'services', service);
          cpSync(issueFor(authority, service), join(folder, 'certs'), { recursive: true });
          return apps.start(folder, { NATS_URL: `tls://${apps.host ?? 'localhost'}:${cluster!.port}`, NATS_JS_API_PREFIX: 'JS.S.API', NATS_INBOX_PREFIX: `_INBOX_${service}`, SPIFFE_CERT_DIR: 'certs' });
        };
        [shop, audit] = [await startInside('shop'), await startInside('audit')];
        expect(await place('inside')).toBe(true);
        await waitFor(() => listGot().length === 4);
        expect(listGot().sort()).toEqual(['again inside', 'close', 'note inside', 'record inside']);
        const { consumers } = await openManager(cluster);
        for (let i = 0; i < 50 && (await consumers.info('ORDER', 'audit')).num_ack_pending > 0; i++) await Bun.sleep(100);
        expect((await consumers.info('ORDER', 'audit')).num_ack_pending).toBe(0);
      } finally {
        await stopBroker(cluster);
        authority.remove();
      }
    }, 300_000);
  });
}
