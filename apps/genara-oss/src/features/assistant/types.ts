// "error" is UI-only and never sent to the model; every other role is an OpenAI wire role.
export type AssistantRole = "system" | "user" | "assistant" | "tool" | "error";

export type AssistantToolCall = {
  id: string;
  name: string;
  arguments: string;
};

// `total` is the server's figure, not prompt+completion: a cached prompt makes them disagree.
export type TokenUsage = {
  prompt: number;
  completion: number;
  total: number;
};

export type AssistantMessage = {
  id: string;
  role: AssistantRole;
  content: string;
  reasoning?: string;
  reasoningMs?: number;
  usage?: TokenUsage;
  toolCalls?: AssistantToolCall[];
  toolCallId?: string;
  toolName?: string;
  // Sent to the model, never rendered: the auto-run nudge would look like the user talking to themselves.
  hidden?: boolean;
  createdAt: number;
};

// read: no create tools offered; manual: every create waits for a click; auto: creates on its own.
export type AssistantMode = "read" | "manual" | "auto";

export type AssistantConversation = {
  id: string;
  title: string;
  messages: AssistantMessage[];
  activity: ToolCallActivity[];
  // Summed over every round of every turn: one auto run is dozens of requests.
  usage?: TokenUsage;
  createdAt: number;
};

export type HttpHeader = { name: string; value: string };

// The model lives behind this program's proxy: no key and no foreign address ever reaches the browser.
export type AssistantEndpoint = {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  maxTokens?: number;
  thinking: boolean;
};

export type AssistantConfig = {
  enabled: boolean;
  // Empty means the default model of the saved connection.
  model: string;
  thinking: boolean;
  maxTokens?: number;
  temperature: number;
  maxToolRounds: number;
  shareProjectContext: boolean;
  mode: AssistantMode;
};

export type AssistantField = {
  id: string;
  label: string;
  group: string;
  description?: string;
  multiline: boolean;
  maxLength?: number;
  readOnly: boolean;
  read: () => string;
  write: (value: string) => void;
};

export type ToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

// `display` is what the panel shows, so a filled field reads as an action, not a wall of JSON.
export type ToolResult = {
  content: string;
  display: string;
  // Set by every write tool: what an aborted run lists as already done.
  changed?: string;
  failed?: boolean;
};

export type ChatCompletionMessage = {
  role: AssistantRole;
  content: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
};

export type ToolCallActivity = {
  id: string;
  name: string;
  display: string;
  failed: boolean;
  at: number;
};

export type StreamEvent =
  | { type: "text"; delta: string }
  | { type: "reasoning"; delta: string }
  | { type: "usage"; usage: TokenUsage }
  | { type: "tool-calls"; calls: AssistantToolCall[] }
  | { type: "done"; finishReason: string | null };
