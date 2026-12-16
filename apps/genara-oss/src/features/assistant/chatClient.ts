"use client";

import { chatCompletionsUrl, modelsUrl } from "./config";
import { assistantTools } from "./tools";
import type {
  AssistantToolCall,
  ChatCompletionMessage,
  StreamEvent,
  TokenUsage,
  ToolDefinition,
} from "./types";

export class AssistantRequestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "AssistantRequestError";
    this.status = status;
  }
}

type StreamOptions = {
  baseUrl: string;
  headers: Record<string, string>;
  model: string;
  temperature: number;
  maxTokens?: number;
  thinking: boolean;
  messages: ChatCompletionMessage[];
  tools?: ToolDefinition[];
  signal: AbortSignal;
};

type DeltaToolCall = {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
};

type StreamChunk = {
  choices?: {
    delta?: {
      content?: string | null;
      // Ollama sends `reasoning`; vLLM and DeepSeek-compatible servers send `reasoning_content`.
      reasoning?: string | null;
      reasoning_content?: string | null;
      tool_calls?: DeltaToolCall[];
    };
    finish_reason?: string | null;
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  } | null;
};

const THINK_OPEN = "<think>";
const THINK_CLOSE = "</think>";

// Holds back a trailing partial tag: "…and <thi" may become an opening tag in the next chunk.
function openTagTail(buffer: string, tag: string): number {
  for (let length = Math.min(tag.length - 1, buffer.length); length > 0; length -= 1) {
    if (buffer.endsWith(tag.slice(0, length))) return length;
  }
  return 0;
}

// qwen3 on Ollama's /v1 route inlines thinking as `<think>…</think>` instead of `delta.reasoning`.
export class ThinkingSplitter {
  private buffer = "";
  private inside = false;

  push(delta: string): { text: string; reasoning: string } {
    this.buffer += delta;
    let text = "";
    let reasoning = "";

    while (this.buffer) {
      const tag = this.inside ? THINK_CLOSE : THINK_OPEN;
      const at = this.buffer.indexOf(tag);

      if (at !== -1) {
        const head = this.buffer.slice(0, at);
        if (this.inside) reasoning += head;
        else text += head;
        this.buffer = this.buffer.slice(at + tag.length);
        this.inside = !this.inside;
        continue;
      }

      const keep = openTagTail(this.buffer, tag);
      const emit = this.buffer.slice(0, this.buffer.length - keep);
      if (this.inside) reasoning += emit;
      else text += emit;
      this.buffer = this.buffer.slice(this.buffer.length - keep);
      break;
    }

    return { text, reasoning };
  }

  flush(): { text: string; reasoning: string } {
    const rest = this.buffer;
    this.buffer = "";
    return this.inside ? { text: "", reasoning: rest } : { text: rest, reasoning: "" };
  }
}

// A tool call arrives spread over chunks keyed by index; its arguments are appended token by token.
class ToolCallBuffer {
  private readonly byIndex = new Map<number, AssistantToolCall>();

  absorb(deltas: DeltaToolCall[]): void {
    deltas.forEach((delta, position) => {
      const index = delta.index ?? position;
      const existing = this.byIndex.get(index) ?? { id: "", name: "", arguments: "" };
      this.byIndex.set(index, {
        id: delta.id ?? existing.id,
        name: delta.function?.name ?? existing.name,
        arguments: existing.arguments + (delta.function?.arguments ?? ""),
      });
    });
  }

  drain(): AssistantToolCall[] {
    return [...this.byIndex.entries()]
      .sort(([a], [b]) => a - b)
      .map(([index, call]) => ({ ...call, id: call.id || `call_${index}` }))
      .filter((call) => call.name);
  }
}

// reasoning_effort "none" is Ollama's only thinking off-switch, Groq rejects it: drop per address.
const refusesEffortNone = new Set<string>();

const chatBody = (options: StreamOptions, withEffortNone: boolean) =>
  JSON.stringify({
    model: options.model,
    temperature: options.temperature,
    ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
    ...(withEffortNone ? { reasoning_effort: "none" } : {}),
    stream: true,
    // Without it a streamed answer reports no usage; servers that do not know it ignore it.
    stream_options: { include_usage: true },
    messages: options.messages,
    ...(options.tools?.length ? { tools: options.tools, tool_choice: "auto" } : {}),
  });

export async function* streamChat(options: StreamOptions): AsyncGenerator<StreamEvent> {
  const init: RequestInit = {
    method: "POST",
    headers: options.headers,
    credentials: "omit",
    signal: options.signal,
  };
  const withEffortNone = !options.thinking && !refusesEffortNone.has(options.baseUrl);

  let response = await fetch(chatCompletionsUrl(options.baseUrl), {
    ...init,
    body: chatBody(options, withEffortNone),
  });

  if (response.status === 400 && withEffortNone) {
    const complaint = await response.text().catch(() => "");
    if (complaint.includes("reasoning_effort")) {
      refusesEffortNone.add(options.baseUrl);
      response = await fetch(chatCompletionsUrl(options.baseUrl), {
        ...init,
        body: chatBody(options, false),
      });
    }
  }

  if (!response.ok || !response.body) {
    throw new AssistantRequestError(response.status, `chat/completions answered ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const toolCalls = new ToolCallBuffer();
  const thinking = new ThinkingSplitter();
  let buffer = "";
  let finishReason: string | null = null;
  let usage: TokenUsage | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // SSE frames are separated by a blank line; a frame may hold several `data:` lines.
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";

    for (const frame of frames) {
      for (const line of frame.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;

        let chunk: StreamChunk;
        try {
          chunk = JSON.parse(payload) as StreamChunk;
        } catch {
          continue;
        }

        if (chunk.usage) {
          usage = {
            prompt: chunk.usage.prompt_tokens ?? 0,
            completion: chunk.usage.completion_tokens ?? 0,
            total:
              chunk.usage.total_tokens ??
              (chunk.usage.prompt_tokens ?? 0) + (chunk.usage.completion_tokens ?? 0),
          };
        }

        const choice = chunk.choices?.[0];
        const reasoning = choice?.delta?.reasoning ?? choice?.delta?.reasoning_content;
        if (reasoning) yield { type: "reasoning", delta: reasoning };
        if (choice?.delta?.content) {
          const split = thinking.push(choice.delta.content);
          if (split.reasoning) yield { type: "reasoning", delta: split.reasoning };
          if (split.text) yield { type: "text", delta: split.text };
        }
        if (choice?.delta?.tool_calls) toolCalls.absorb(choice.delta.tool_calls);
        if (choice?.finish_reason) finishReason = choice.finish_reason;
      }
    }
  }

  const tail = thinking.flush();
  if (tail.reasoning) yield { type: "reasoning", delta: tail.reasoning };
  if (tail.text) yield { type: "text", delta: tail.text };

  const calls = toolCalls.drain();
  if (calls.length) yield { type: "tool-calls", calls };
  if (usage) yield { type: "usage", usage };
  yield { type: "done", finishReason };
}

export async function fetchModels(
  baseUrl: string,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<string[]> {
  const response = await fetch(modelsUrl(baseUrl), {
    headers,
    credentials: "omit",
    signal,
  });
  if (!response.ok) {
    throw new AssistantRequestError(response.status, `models answered ${response.status}`);
  }
  const body = (await response.json()) as { data?: { id?: string }[] };
  // Sorted: OpenRouter returns hundreds of models in no scannable order.
  return (body.data ?? [])
    .map((entry) => entry.id)
    .filter((id): id is string => Boolean(id))
    .sort((a, b) => a.localeCompare(b));
}

// `/models` does not prove the key (OpenRouter serves it to an invalid one); a 1-token completion does.
export async function probeEndpoint(
  baseUrl: string,
  headers: Record<string, string>,
  model: string,
  hasKey: boolean,
): Promise<{ models: number; keyChecked: boolean }> {
  const models = await fetchModels(baseUrl, headers);
  if (!hasKey || !model) return { models: models.length, keyChecked: false };

  const response = await fetch(chatCompletionsUrl(baseUrl), {
    method: "POST",
    headers,
    credentials: "omit",
    body: JSON.stringify({
      model,
      max_tokens: 1,
      messages: [{ role: "user", content: "ping" }],
    }),
  });

  if (!response.ok) {
    throw new AssistantRequestError(response.status, `chat/completions answered ${response.status}`);
  }
  return { models: models.length, keyChecked: true };
}

export const builtinTools = () => assistantTools;
