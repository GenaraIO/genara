# agent-token-proxy

A small pass-through proxy for benchmarking coding agents against an LLM server, such as a local Ollama.
It sits between the agent harness and the model server and changes nothing on the wire.

- **Forwards every request unchanged.** Any path, any method, any API dialect.
  There is no translation layer, so nothing gets lost on the way, cache counts included.
- **Logs every call to JSONL.** Each row holds the request body and the raw response text.
  Streams are kept byte for byte.
- **Counts tokens the same way for every dialect:** OpenAI Chat Completions, OpenAI Responses,
  Anthropic Messages and Ollama's native API. Each count has prompt, completion and cache reads.
- **Groups calls by trial.** The API key names the trial, and every row carries the trial name.
- **Caps tokens per trial.** Once a trial has used its budget, model calls answer `400`.
  By default the budget counts new prompt tokens plus output. With `CAP_MODE=total`, cache hits count too.

## Why

Agent harnesses report their own token usage. That makes their numbers hard to compare. Some harnesses
report nothing at all. A gateway that translates between APIs, such as LiteLLM, can drop cache counts.
This proxy measures on the wire, the same way for every harness.

## Run

Needs [Bun](https://bun.sh).

```sh
UPSTREAM_URL=http://127.0.0.1:11434 PROXY_PORT=11435 PROXY_LOG=proxy.jsonl bun src/proxy.ts
```

Point the agent at `http://127.0.0.1:11435` instead of the model server. To reach the proxy from
containers, set `PROXY_HOST=0.0.0.0`. Read the security note below first.

| Variable | Default | Meaning |
| --- | --- | --- |
| `UPSTREAM_URL` | `http://127.0.0.1:11434` | Model server to forward to |
| `PROXY_PORT` | `11435` | Port to listen on |
| `PROXY_HOST` | `127.0.0.1` | Address to listen on |
| `PROXY_LOG` | `proxy.jsonl` | Log file, one JSON row per call |
| `CAP_MODE` | `uncached` | `uncached`: new prompt tokens + output count against the cap; `total`: cache hits count too |

## Trials and token cap

Each trial has a key. The agent sends it as its API key, either as `Authorization: Bearer <key>` or as
`x-api-key: <key>`. The proxy counts every call under the trial of that key, so several trials can run at once.

```sh
# Open a trial with a cap of 10 million tokens. Without "key", the name is the key.
curl -s localhost:11435/__trial -d '{"name":"library-run-1","key":"k-123","cap":10000000}'
# Read one trial: prompt, completion, cacheRead, spent, capped, inflight, open.
curl -s 'localhost:11435/__trial?key=k-123'
# List all trials.
curl -s localhost:11435/__trial
# Close the trial. Its counters stay readable.
curl -s -X DELETE 'localhost:11435/__trial?key=k-123'
```

A cap of `0` means no cap. A model call with an unknown key, or with the key of a closed trial, answers `403`.
So an agent that outlives its trial cannot spend tokens on the next one. Calls to other paths, such as Ollama's
`/api/show`, pass without a key.

`inflight` counts the trial's requests that are still streaming. Read the final totals only once it is `0`.

## Log row

```json
{"id":12,"at":1797002858000,"ms":5120,"trial":"library-run-1","path":"/v1/messages","status":200,
 "usage":{"prompt":20500,"completion":310,"cacheRead":20000},"agent":"<user-agent>",
 "request":"<request body>","response":"<raw response text>"}
```

## Security

The log holds full prompts and answers. Treat it like the conversations themselves.
The proxy has no authentication. Do not expose it beyond the machine or the container network that needs it.

## Test

```sh
bun test
```
