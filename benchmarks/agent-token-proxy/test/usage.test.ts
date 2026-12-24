import { describe, expect, test } from 'bun:test';
import { readUsage } from '../src/usage';

const sse = (...chunks: unknown[]) => chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n';
const ndjson = (...chunks: unknown[]) => chunks.map((chunk) => JSON.stringify(chunk)).join('\n') + '\n';

describe('readUsage', () => {
  test('OpenAI chat completions, plain JSON with cached tokens', () => {
    const body = JSON.stringify({ choices: [], usage: { prompt_tokens: 1200, completion_tokens: 40, prompt_tokens_details: { cached_tokens: 1000 } } });
    expect(readUsage(body)).toEqual({ prompt: 1200, completion: 40, cacheRead: 1000 });
  });

  test('OpenAI chat completions, stream with usage in the last chunk', () => {
    const body = sse({ choices: [{ delta: { content: 'hi' } }] }, { choices: [], usage: { prompt_tokens: 300, completion_tokens: 7 } });
    expect(readUsage(body)).toEqual({ prompt: 300, completion: 7, cacheRead: 0 });
  });

  test('OpenAI responses, stream with response.completed', () => {
    const body = sse({ type: 'response.output_text.delta', delta: 'x' }, { type: 'response.completed', response: { usage: { input_tokens: 900, output_tokens: 12, input_tokens_details: { cached_tokens: 800 } } } });
    expect(readUsage(body)).toEqual({ prompt: 900, completion: 12, cacheRead: 800 });
  });

  test('Anthropic messages, stream: prompt counts input plus cache reads', () => {
    const body = sse(
      { type: 'message_start', message: { usage: { input_tokens: 50, cache_read_input_tokens: 2000, output_tokens: 1 } } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: 'ok' } },
      { type: 'message_delta', usage: { input_tokens: 50, cache_read_input_tokens: 2000, output_tokens: 30 } },
    );
    expect(readUsage(body)).toEqual({ prompt: 2050, completion: 30, cacheRead: 2000 });
  });

  test('Ollama native chat, NDJSON stream', () => {
    const body = ndjson({ message: { content: 'a' }, done: false }, { message: { content: '' }, done: true, prompt_eval_count: 640, eval_count: 25 });
    expect(readUsage(body)).toEqual({ prompt: 640, completion: 25, cacheRead: 0 });
  });

  test('error or empty answer gives zero usage', () => {
    expect(readUsage('')).toEqual({ prompt: 0, completion: 0, cacheRead: 0 });
    expect(readUsage('405 method not allowed')).toEqual({ prompt: 0, completion: 0, cacheRead: 0 });
    expect(readUsage('{"error":{"message":"x"}}')).toEqual({ prompt: 0, completion: 0, cacheRead: 0 });
  });
});
