// Token usage from one raw model response, whatever the API dialect: OpenAI Chat, OpenAI Responses, Anthropic Messages, Ollama native.
const readNumber = (value: unknown) => (typeof value === 'number' ? value : 0);

// Usage from a JSON body, SSE ("data: {...}") lines or NDJSON lines; the last chunk with usage wins per field.
export function readUsage(text: string): { prompt: number; completion: number; cacheRead: number } {
  const usage = { prompt: 0, completion: 0, cacheRead: 0 };
  // An SSE line "data: {...}" carries one JSON chunk; other lines are tried as NDJSON or a whole JSON body.
  const lines = text.split('\n').map((line) => (line.startsWith('data:') ? line.slice(5).trim() : line.trim()));
  for (const line of [...lines, text]) {
    if (!line.startsWith('{')) continue;
    let data: any;
    try {
      data = JSON.parse(line);
    } catch {
      continue;
    }
    const found = data.usage ?? data.message?.usage ?? data.response?.usage;
    if (found) {
      const prompt = readNumber(found.prompt_tokens) || readNumber(found.input_tokens) + readNumber(found.cache_read_input_tokens);
      if (prompt) usage.prompt = prompt;
      const completion = readNumber(found.completion_tokens) || readNumber(found.output_tokens);
      if (completion) usage.completion = completion;
      const cacheRead = readNumber(found.cache_read_input_tokens) || readNumber(found.prompt_tokens_details?.cached_tokens) || readNumber(found.input_tokens_details?.cached_tokens);
      if (cacheRead) usage.cacheRead = cacheRead;
    }
    if (data.prompt_eval_count) usage.prompt = data.prompt_eval_count;
    if (data.eval_count) usage.completion = data.eval_count;
  }
  return usage;
}

