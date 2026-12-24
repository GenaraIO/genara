import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readKey, startProxy } from '../src/proxy';

const usage = { prompt_tokens: 100, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 60 } };
let release: () => void = () => {};
const upstream = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/slow/chat/completions') await new Promise<void>((resolve) => { release = resolve; });
    if (url.pathname === '/broken/chat/completions') return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('data: {')); controller.error(new Error('cut')); } }));
    if (url.pathname === '/empty/chat/completions') return new Response(null, { status: 204 });
    return Response.json({ choices: [], usage });
  },
});
const log = join(mkdtempSync(join(tmpdir(), 'proxy-test-')), 'proxy.jsonl');
let proxy: ReturnType<typeof startProxy>;
let base = '';

const control = (init?: RequestInit, query = '') => fetch(`${base}/__trial${query}`, init).then((response) => response.json() as Promise<Record<string, unknown>>);
const open = (body: object) => control({ method: 'POST', body: JSON.stringify(body) });
const chat = (key: string, path = '/v1/chat/completions', header = 'authorization') =>
  fetch(base + path, { method: 'POST', headers: { [header]: header === 'authorization' ? `Bearer ${key}` : key }, body: '{}' });

beforeAll(() => {
  proxy = startProxy({ target: `http://127.0.0.1:${upstream.port}`, log, port: 0, host: '127.0.0.1', capMode: 'total' });
  base = `http://127.0.0.1:${proxy.port}`;
});
afterAll(() => {
  proxy.stop(true);
  upstream.stop(true);
});

describe('readKey', () => {
  test('takes x-api-key first, then the bearer token, else empty', () => {
    expect(readKey(new Headers({ 'x-api-key': 'a', authorization: 'Bearer b' }))).toBe('a');
    expect(readKey(new Headers({ authorization: 'bearer b' }))).toBe('b');
    expect(readKey(new Headers())).toBe('');
  });
});

describe('trials per key', () => {
  test('counts each trial under its own key, bearer and x-api-key alike', async () => {
    await open({ name: 'one', key: 'k1', cap: 0 });
    await open({ name: 'two', key: 'k2', cap: 0 });
    expect((await chat('k1')).status).toBe(200);
    expect((await chat('k2', '/v1/messages', 'x-api-key')).status).toBe(200);
    await Bun.sleep(20);
    expect(await control(undefined, '?key=k1')).toMatchObject({ name: 'one', prompt: 100, completion: 10, cacheRead: 60, spent: 110, inflight: 0 });
    expect(await control(undefined, '?key=k2')).toMatchObject({ name: 'two', spent: 110 });
  });

  test('the key defaults to the name', async () => {
    expect(await open({ name: 'plain-name' })).toMatchObject({ key: 'plain-name', cap: 0 });
  });

  test('refuses model calls with an unknown key and logs them', async () => {
    const response = await chat('nobody');
    expect(response.status).toBe(403);
    expect(readFileSync(log, 'utf8')).toContain('"refused":"unknown"');
  });

  test('a closed trial refuses further model calls but keeps its counters', async () => {
    await open({ name: 'closing', key: 'k3' });
    await chat('k3');
    await Bun.sleep(20);
    const closed = await control({ method: 'DELETE' }, '?key=k3');
    expect(closed).toMatchObject({ open: false, spent: 110 });
    const response = await chat('k3', '/v1/messages');
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ type: 'error' });
  });

  test('closing an unknown key and reading an unknown key answer 404', async () => {
    expect((await fetch(`${base}/__trial?key=none`, { method: 'DELETE' })).status).toBe(404);
    expect((await fetch(`${base}/__trial?key=none`)).status).toBe(404);
  });

  test('lists all trials without a key', async () => {
    const list = (await control()) as { trials: { key: string }[] };
    expect(list.trials.map((trial) => trial.key)).toContain('k1');
  });

  test('stops a trial at its cap', async () => {
    await open({ name: 'capped', key: 'k4', cap: 100 });
    expect((await chat('k4')).status).toBe(200);
    await Bun.sleep(20);
    const response = await chat('k4');
    expect(response.status).toBe(400);
    expect(await control(undefined, '?key=k4')).toMatchObject({ capped: true });
  });

  test('counts a streaming request as inflight until it ends', async () => {
    await open({ name: 'slow', key: 'k5' });
    const pending = chat('k5', '/slow/chat/completions');
    await Bun.sleep(50);
    expect(await control(undefined, '?key=k5')).toMatchObject({ inflight: 1 });
    release();
    await (await pending).text();
    await Bun.sleep(20);
    expect(await control(undefined, '?key=k5')).toMatchObject({ inflight: 0, spent: 110 });
  });

  test('forwards non-model paths without a key and an empty body', async () => {
    expect((await fetch(`${base}/api/version`)).status).toBe(200);
    await open({ name: 'empty', key: 'k6' });
    expect((await chat('k6', '/empty/chat/completions')).status).toBe(204);
    expect(await control(undefined, '?key=k6')).toMatchObject({ inflight: 0 });
  });

  test('answers 502 when the upstream fails', async () => {
    await open({ name: 'down', key: 'k7' });
    const dead = startProxy({ target: 'http://127.0.0.1:1', log, port: 0, host: '127.0.0.1', capMode: 'uncached' });
    await fetch(`http://127.0.0.1:${dead.port}/__trial`, { method: 'POST', body: JSON.stringify({ name: 'down', key: 'k7' }) });
    const response = await fetch(`http://127.0.0.1:${dead.port}/v1/chat/completions`, { method: 'POST', headers: { authorization: 'Bearer k7' }, body: '{}' });
    expect(response.status).toBe(502);
    dead.stop(true);
  });

  test('logs a broken upstream answer instead of crashing', async () => {
    await open({ name: 'broken', key: 'k8' });
    await chat('k8', '/broken/chat/completions').then((response) => response.text()).catch(() => '');
    await Bun.sleep(20);
    expect(await control(undefined, '?key=k8')).toMatchObject({ inflight: 0 });
    expect((await fetch(`${base}/api/version`)).status).toBe(200);
  });
});
