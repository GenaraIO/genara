// Logging proxy in front of an LLM server: forwards every request unchanged, logs request and raw response per call,
// counts tokens per trial (the trial is the caller's API key) and refuses model calls once a trial's cap is used up.
import { appendFileSync } from 'node:fs';
import { readUsage } from './usage';

const MODEL_PATHS = ['/chat/completions', '/responses', '/messages', '/api/chat', '/api/generate'];

type CapMode = 'total' | 'uncached';
type Trial = { name: string; key: string; cap: number; prompt: number; completion: number; cacheRead: number; capped: boolean; inflight: number; open: boolean };

export type ProxyOptions = { target: string; log: string; port: number; host: string; capMode: CapMode };

// Bearer token of "Authorization: Bearer <key>" (OpenAI style); Anthropic clients send x-api-key instead.
const BEARER = /^Bearer\s+(.+)$/i;

export function readKey(headers: Headers): string {
  const bearer = BEARER.exec(headers.get('authorization') ?? '');
  return headers.get('x-api-key') ?? bearer?.[1] ?? '';
}

export function startProxy(options: ProxyOptions) {
  const { target, log, capMode } = options;
  const trials = new Map<string, Trial>();
  let seq = 0;
  const spent = (trial: Trial) => trial.prompt + trial.completion - (capMode === 'total' ? 0 : trial.cacheRead);
  const show = (trial: Trial) => ({ name: trial.name, key: trial.key, cap: trial.cap, prompt: trial.prompt, completion: trial.completion, cacheRead: trial.cacheRead, capped: trial.capped, spent: spent(trial), capMode, inflight: trial.inflight, open: trial.open });
  const write = (row: object) => appendFileSync(log, JSON.stringify(row) + '\n');

  function refuse(path: string, status: number, message: string) {
    // Anthropic clients expect {type:"error",error:{...}}, OpenAI clients {error:{message}}; both fields are present.
    const body = path.endsWith('/messages') ? { type: 'error', error: { type: 'invalid_request_error', message } } : { error: { message, type: 'budget_exceeded', code: 'budget_exceeded' } };
    return Response.json(body, { status });
  }

  async function control(request: Request, url: URL) {
    if (request.method === 'POST') {
      const { name, cap, key } = (await request.json()) as { name: string; cap?: number; key?: string };
      const id = key || name;
      trials.set(id, { name, key: id, cap: cap ?? 0, prompt: 0, completion: 0, cacheRead: 0, capped: false, inflight: 0, open: true });
      return Response.json(show(trials.get(id)!));
    }
    if (request.method === 'DELETE') {
      const trial = trials.get(url.searchParams.get('key') ?? '');
      if (!trial) return Response.json({ error: 'unknown trial key' }, { status: 404 });
      trial.open = false;
      return Response.json(show(trial));
    }
    const key = url.searchParams.get('key');
    if (key === null) return Response.json({ trials: [...trials.values()].map(show) });
    const trial = trials.get(key);
    return trial ? Response.json(show(trial)) : Response.json({ error: 'unknown trial key' }, { status: 404 });
  }

  return Bun.serve({
    port: options.port,
    hostname: options.host,
    // 0 disables Bun's idle timeout: a model can think for minutes before the first byte (bun.com/docs/api/http).
    idleTimeout: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === '/__trial') return control(request, url);
      const isModel = MODEL_PATHS.some((path) => url.pathname.endsWith(path));
      const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.text();
      const started = Date.now();
      const id = ++seq;
      const trial = trials.get(readKey(request.headers));
      const name = trial?.name ?? '';
      const agent = request.headers.get('user-agent');
      if (isModel && !trial?.open) {
        // A call from an agent whose trial is closed or unknown must not land on another trial.
        write({ id, at: started, ms: 0, trial: name, path: url.pathname, status: 403, refused: trial ? 'closed' : 'unknown', agent, request: body, response: '' });
        return refuse(url.pathname, 403, trial ? 'this benchmark trial is closed' : 'unknown benchmark trial key');
      }
      if (isModel && trial!.cap && spent(trial!) >= trial!.cap) {
        trial!.capped = true;
        write({ id, at: started, ms: 0, trial: name, path: url.pathname, status: 400, capped: true, agent, request: body, response: '' });
        return refuse(url.pathname, 400, `token budget of this benchmark trial is used up (${trial!.cap} ${capMode} tokens)`);
      }
      const headers = new Headers(request.headers);
      headers.delete('host');
      if (trial) trial.inflight++;
      const done = () => { if (trial) trial.inflight--; };
      let answer: Response;
      try {
        answer = await fetch(target + url.pathname + url.search, { method: request.method, headers, body });
      } catch (error) {
        done();
        write({ id, at: started, ms: Date.now() - started, trial: name, path: url.pathname, status: 502, error: String(error), agent, request: body, response: '' });
        return Response.json({ error: { message: `upstream failed: ${error}` } }, { status: 502 });
      }
      const [mine, theirs] = answer.body ? answer.body.tee() : [null, null];
      if (mine) {
        new Response(mine).text().then((text) => {
          const usage = isModel ? readUsage(text) : { prompt: 0, completion: 0, cacheRead: 0 };
          if (trial) {
            trial.prompt += usage.prompt;
            trial.completion += usage.completion;
            trial.cacheRead += usage.cacheRead;
          }
          done();
          write({ id, at: started, ms: Date.now() - started, trial: name, path: url.pathname, status: answer.status, usage, agent, request: body, response: text });
        }).catch((error) => {
          // A stream that breaks off must not take the proxy down; the row keeps the error.
          done();
          write({ id, at: started, ms: Date.now() - started, trial: name, path: url.pathname, status: answer.status, error: String(error), agent, request: body, response: '' });
        });
      } else {
        done();
      }
      const out = new Headers(answer.headers);
      out.delete('content-encoding');
      out.delete('content-length');
      return new Response(theirs, { status: answer.status, headers: out });
    },
  });
}

if (import.meta.main) {
  const options: ProxyOptions = {
    target: process.env.UPSTREAM_URL ?? process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434',
    log: process.env.PROXY_LOG ?? 'proxy.jsonl',
    port: Number(process.env.PROXY_PORT ?? 11435),
    host: process.env.PROXY_HOST ?? '127.0.0.1',
    // CAP_MODE=total counts cache hits too; uncached (default) counts only new prompt tokens plus output.
    capMode: process.env.CAP_MODE === 'total' ? 'total' : 'uncached',
  };
  startProxy(options);
  console.log(`agent-token-proxy on ${options.host}:${options.port} -> ${options.target}`);
}
