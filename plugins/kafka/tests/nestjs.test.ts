import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { ev, fn, runStack, type StackInput, stubSpec } from '@genara-io/plugin-testing';
import nestManifestJson from '../../nestjs/plugin.json';
import nestModule from '../../nestjs/src/apply';
import { buildCallsSpec } from '../../nestjs/tests/calls-fixture';
import valibotManifestJson from '../../valibot/plugin.json';
import valibotModule from '../../valibot/src/apply';
import zodManifestJson from '../../zod/plugin.json';
import zodModule from '../../zod/src/apply';
import manifestJson from '../plugin.json';
import module from '../src/apply';

const load = (raw: unknown) => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

// Below the plugin, so the app finds the packages of the workspace.
const root = mkdtempSync(join(import.meta.dir, '..', '.running-app-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

// Stands in for the client: hands over the messages of MESSAGES one by one, again where the app throws, as the real one does.
const CLIENT = `
const messages = JSON.parse(process.env.MESSAGES);
const consumer = {
  connect: async () => {},
  subscribe: async () => {},
  disconnect: async () => {},
  run: async ({ eachMessage }) => {
    for (const [offset, value] of messages.entries()) {
      for (let attempt = 1; ; attempt++) {
        const failed = await eachMessage({ topic: 'order.placed', partition: 0, message: { offset: String(offset), key: Buffer.from('private key'), value: Buffer.from(value) } }).then(() => false, () => true);
        if (!failed) break;
        console.log('AGAIN ' + offset);
        if (attempt === 5) break;
      }
    }
    console.log('END');
  },
};
module.exports = { KafkaJS: { Kafka: class { consumer() { return consumer; } } } };
`;

// The plugin of each way to declare a data type, and what the handlers read an event with.
const STYLES: Record<string, { plugins: StackInput['plugins']; reads: string }> = {
  'class-validator': { plugins: [], reads: 'readClass(Order, payload)' },
  zod: { plugins: [{ manifest: load(zodManifestJson), module: zodModule }], reads: 'readSchema(orderSchema, payload)' },
  valibot: { plugins: [{ manifest: load(valibotManifestJson), module: valibotModule }], reads: 'readSchema(orderSchema, payload)' },
};

const run = async (style: string, messages: string[]): Promise<string> => {
  const store = new MemoryStore();
  const specData = buildCallsSpec([[ev('placed'), fn('record')]], (spec) => Object.assign(spec.dataTypes['order']!, { declarationStyle: style }));
  const stack = [...STYLES[style]!.plugins, { manifest: load(nestManifestJson), module: nestModule }, { manifest: load(manifestJson), module }];
  expect((await runStack(store, { plugins: stack, services: Object.keys(specData.services).map((id) => ({ id })), spec: stubSpec(), specData })).errors).toEqual([]);

  expect(store.read('services/audit/src/kafka/kafka-handlers.ts')).toContain(`await this.audit.record(await ${STYLES[style]!.reads});`);

  const app = join(root, style);
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(app, path)), { recursive: true });
    writeFileSync(join(app, path), text);
  };
  for (const path of store.list().filter((entry) => entry.startsWith('services/audit/'))) write(path.slice('services/audit/'.length), store.read(path)!);
  write('node_modules/@confluentinc/kafka-javascript/index.js', CLIENT);
  const empty = 'async record({ id, total }: Order): Promise<void> {}';
  const service = store.read('services/audit/src/audit/audit.service.ts')!;
  expect(service).toContain(empty);
  // Fails twice for one event, with the error of a check of its own: that is no unreadable event.
  const body = `console.log('GOT', id, total); if (id === 'flaky' && ++this.tries < 3) throw new TypeError('the answer does not have the shape of its data type');`;
  write('src/audit/audit.service.ts', service.replace(empty, `private tries = 0;\n  async record({ id, total }: Order): Promise<void> { ${body} }`));

  const running = Bun.spawn([process.execPath, 'src/main.ts'], { cwd: app, env: { PATH: process.env.PATH, PORT: '0', NO_COLOR: '1', MESSAGES: JSON.stringify(messages) }, stdout: 'pipe', stderr: 'pipe' });
  const errors = new Response(running.stderr).text();
  const timer = setTimeout(() => running.kill(), 20_000);
  let output = '';
  const decoder = new TextDecoder();
  for await (const chunk of running.stdout) {
    output += decoder.decode(chunk, { stream: true });
    if (output.includes('END\n')) running.kill();
  }
  clearTimeout(timer);
  return output + (await errors);
};

const MESSAGES = [
  '{"id":"a","total":1}',
  '{"id":"private words"',
  '{"id":"private words","total":"private words"}',
  '{"id":"private words"}',
  'null',
  '["private words"]',
  '{"id":"flaky","total":2}',
  '{"id":"b","total":3,"new":true}',
];

describe('a NestJS app that receives events', () => {
  it.each(Object.keys(STYLES))('leaves out what does not fit its data type, and hands over again what a method did not take: %s', async (style) => {
    const output = await run(style, MESSAGES);
    const lines = output.split('\n');
    // Lines the app and the stand-in print, not those of the log of NestJS.
    expect(lines.filter((line) => /^(GOT|AGAIN|END)/.test(line))).toEqual(['GOT a 1', 'GOT flaky 2', 'AGAIN 6', 'GOT flaky 2', 'AGAIN 6', 'GOT flaky 2', 'GOT b 3', 'END']);
    // The place, the reason and the fields of a line of the log.
    const skipped = lines.flatMap((line) => /skipped (.*)$/.exec(line)?.[1] ?? []);
    // The last two: any fields may follow, as each library names them its own way.
    expect(skipped).toEqual([
      'order.placed, partition 0, offset 1: no JSON',
      'order.placed, partition 0, offset 2: the event does not fit its data type (total)',
      'order.placed, partition 0, offset 3: the event does not fit its data type (total)',
      expect.stringMatching(/^order\.placed, partition 0, offset 4: the event does not fit its data type/),
      expect.stringMatching(/^order\.placed, partition 0, offset 5: the event does not fit its data type/),
    ]);
    expect(output).not.toContain('private');
  }, 30_000);
});
