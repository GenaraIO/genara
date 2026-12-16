"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { toast } from "@/store/toastStore";
import { errorText, translate } from "@/i18n";
import { AssistantRequestError, builtinTools, streamChat } from "./chatClient";
import { activeEndpoint, endpointHeaders, useAssistantConfig } from "./config";
import { assistantField } from "./fieldRegistry";
import { executeTool } from "./tools";
import { cancelConfirmation } from "./confirm";
import { cancelChoice } from "./askUser";
import { executeMcpTool, isMcpTool, mcpToolDefinitions } from "./mcp";
import { fieldSuggestionPrompt, systemPrompt } from "./prompt";
import type {
  AssistantConversation,
  AssistantMode,
  AssistantToolCall,
  AssistantMessage,
  ChatCompletionMessage,
  TokenUsage,
  ToolCallActivity,
} from "./types";

export const ASSISTANT_PANEL_STORAGE_KEY = "assistant-panel";
export const ASSISTANT_CHAT_STORAGE_KEY = "assistant-chat";

export const ASSISTANT_WIDTH_DEFAULT = 340;
export const ASSISTANT_WIDTH_MIN = 300;

export const assistantWidthMax = (viewport: number) =>
  Math.max(ASSISTANT_WIDTH_MIN, Math.floor(viewport / 2));

export const clampAssistantWidth = (width: number, viewport: number) =>
  Math.round(Math.min(Math.max(width, ASSISTANT_WIDTH_MIN), assistantWidthMax(viewport)));

type PanelState = {
  isOpen: boolean;
  width: number;
  toggle: () => void;
  setOpen: (open: boolean) => void;
  setWidth: (width: number) => void;
};

export const useAssistantPanel = create<PanelState>()(
  persist(
    (set, get) => ({
      isOpen: false,
      width: ASSISTANT_WIDTH_DEFAULT,
      toggle: () => set({ isOpen: !get().isOpen }),
      setOpen: (open) => set({ isOpen: open }),
      setWidth: (width) => set({ width }),
    }),
    { name: ASSISTANT_PANEL_STORAGE_KEY },
  ),
);

type ChatState = {
  conversations: AssistantConversation[];
  activeId: string;
  isStreaming: boolean;
  send: (text: string, projectId: string) => Promise<void>;
  suggestField: (fieldId: string, projectId: string) => Promise<void>;
  stop: () => void;
  clear: () => void;
  startConversation: () => string;
  selectConversation: (id: string) => void;
  removeConversation: (id: string) => void;
  renameConversation: (id: string, title: string) => void;
};

let controller: AbortController | null = null;

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.round(Math.random() * 1e6)}`;

const emptyConversation = (): AssistantConversation => ({
  id: newId(),
  title: "",
  messages: [],
  activity: [],
  usage: { prompt: 0, completion: 0, total: 0 },
  createdAt: Date.now(),
});

const addUsage = (base: TokenUsage | undefined, next: TokenUsage): TokenUsage => ({
  prompt: (base?.prompt ?? 0) + next.prompt,
  completion: (base?.completion ?? 0) + next.completion,
  total: (base?.total ?? 0) + next.total,
});

const titleFrom = (text: string): string => {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > 48 ? `${line.slice(0, 48)}…` : line;
};

function toWire(
  messages: AssistantMessage[],
  projectId: string,
  mode: AssistantMode,
): ChatCompletionMessage[] {
  const wire: ChatCompletionMessage[] = [
    { role: "system", content: systemPrompt(projectId, mode) },
  ];

  for (const message of messages) {
    if (message.role === "error") continue;
    if (message.role === "tool") {
      wire.push({ role: "tool", content: message.content, tool_call_id: message.toolCallId });
      continue;
    }
    if (message.role === "assistant" && message.toolCalls?.length) {
      wire.push({
        role: "assistant",
        content: message.content || null,
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: "function" as const,
          function: { name: call.name, arguments: call.arguments },
        })),
      });
      continue;
    }
    wire.push({ role: message.role, content: message.content });
  }

  return wire;
}

const MAX_NUDGES = 2;

// Small models answer a build request with a prose plan and stop; this pushes them back to the tools.
const NUDGE =
  "You described what you would do but called no tool. Nothing exists until the create_* " +
  "tools run. Continue now: call the tools for the next steps. Do not reply with prose.";

const TOOL_RESULT_LIMIT = 2500;
const RECENT_TOOL_RESULTS = 8;

// Older results shrink to a stub, not removed: the model still needs the call/result pairing.
function trimToolResults(messages: AssistantMessage[]): AssistantMessage[] {
  const toolIndexes = messages.flatMap((message, index) =>
    message.role === "tool" ? [index] : [],
  );
  const keepFrom = toolIndexes[toolIndexes.length - RECENT_TOOL_RESULTS] ?? 0;

  return messages.map((message, index) => {
    if (message.role !== "tool") return message;
    if (index >= keepFrom) {
      return message.content.length > TOOL_RESULT_LIMIT
        ? { ...message, content: `${message.content.slice(0, TOOL_RESULT_LIMIT)}… (truncated)` }
        : message;
    }
    return { ...message, content: '{"note":"earlier result, omitted"}' };
  });
}

function isRepeat(calls: AssistantToolCall[], seen: Set<string>): boolean {
  return calls.every((call) => seen.has(`${call.name}:${call.arguments}`));
}

function parseArguments(raw: string): Record<string, unknown> {
  try {
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function requestErrorCode(error: unknown) {
  if (error instanceof AssistantRequestError) {
    if (error.status === 401 || error.status === 403) {
      return "ERR_CLIENT_ASSISTANT_KEY_REJECTED";
    }
    if (error.status === 409) return "ERR_CLIENT_ASSISTANT_NOT_CONFIGURED";
    return error.status === 404
      ? "ERR_CLIENT_ASSISTANT_MODEL_UNKNOWN"
      : "ERR_CLIENT_ASSISTANT_REQUEST_FAILED";
  }
  return "ERR_CLIENT_ASSISTANT_UNAVAILABLE";
}

export const useAssistantChat = create<ChatState>()(
  persist(
    (set, get) => {
      const first = emptyConversation();

      const patchActive = (patch: (conversation: AssistantConversation) => AssistantConversation) =>
        set((state) => ({
          conversations: state.conversations.map((conversation) =>
            conversation.id === state.activeId ? patch(conversation) : conversation,
          ),
        }));

      const activeMessages = (): AssistantMessage[] =>
        get().conversations.find((conversation) => conversation.id === get().activeId)?.messages ??
        [];

      const appendMessage = (message: AssistantMessage) =>
        patchActive((conversation) => ({
          ...conversation,
          messages: [...conversation.messages, message],
        }));

      const patchMessage = (id: string, patch: Partial<AssistantMessage>) =>
        patchActive((conversation) => ({
          ...conversation,
          messages: conversation.messages.map((message) =>
            message.id === id ? { ...message, ...patch } : message,
          ),
        }));

      const addConversationUsage = (usage: TokenUsage) =>
        patchActive((conversation) => ({
          ...conversation,
          usage: addUsage(conversation.usage, usage),
        }));

      const appendActivity = (entry: ToolCallActivity) =>
        patchActive((conversation) => ({
          ...conversation,
          activity: [...conversation.activity, entry],
        }));

      const runTurn = async (projectId: string): Promise<void> => {
        const config = useAssistantConfig.getState();
        const endpoint = activeEndpoint();
        // Not lower: qwen3:8b often calls one tool per round, so a small cap kills builds half-done.
        const maxRounds =
          config.mode === "auto" ? config.maxToolRounds : Math.min(config.maxToolRounds, 20);
        controller = new AbortController();
        set({ isStreaming: true });

        const mcpContext = {
          projectId,
          mode: config.mode,
          shareProjectContext: config.shareProjectContext,
        };
        const tools = [...builtinTools(), ...(await mcpToolDefinitions(mcpContext))];

        try {
          const seenCalls = new Set<string>();
          const done: string[] = [];
          let nudges = 0;
          let wroteSomething = false;

          for (let round = 0; round <= maxRounds; round += 1) {
            const assistantId = newId();
            const history = activeMessages();
            let text = "";
            let reasoning = "";
            let thoughtFrom = 0;
            let finishReason: string | null = null;
            let calls: AssistantMessage["toolCalls"] = [];

            appendMessage({
              id: assistantId,
              role: "assistant",
              content: "",
              createdAt: Date.now(),
            });

            for await (const event of streamChat({
              baseUrl: endpoint.baseUrl,
              headers: endpointHeaders(),
              model: endpoint.model,
              temperature: config.temperature,
              maxTokens: endpoint.maxTokens,
              thinking: endpoint.thinking,
              messages: toWire(trimToolResults(history), projectId, config.mode),
              tools,
              signal: controller.signal,
            })) {
              if (event.type === "reasoning") {
                if (!reasoning) thoughtFrom = Date.now();
                reasoning += event.delta;
                patchMessage(assistantId, { reasoning, reasoningMs: Date.now() - thoughtFrom });
              }
              if (event.type === "text") {
                text += event.delta;
                patchMessage(assistantId, { content: text });
              }
              if (event.type === "usage") {
                patchMessage(assistantId, { usage: event.usage });
                addConversationUsage(event.usage);
              }
              if (event.type === "tool-calls") {
                calls = event.calls;
                patchMessage(assistantId, { toolCalls: event.calls });
              }
              if (event.type === "done") finishReason = event.finishReason;
            }

            if (!calls.length) {
              if (!text.trim() && !reasoning.trim()) {
                patchMessage(assistantId, {
                  content: errorText("ERR_CLIENT_ASSISTANT_EMPTY_REPLY"),
                });
                return;
              }
              // Thinking can eat the whole token ceiling; without this the turn ends in silence.
              if (finishReason === "length") {
                const cut = errorText("ERR_CLIENT_ASSISTANT_ANSWER_TRUNCATED");
                if (text.trim()) {
                  appendMessage({
                    id: newId(),
                    role: "error",
                    content: cut,
                    createdAt: Date.now(),
                  });
                } else {
                  patchMessage(assistantId, { content: cut });
                }
                return;
              }
              // Only before anything was created: a finished job or a plain question must still end.
              if (config.mode === "auto" && !wroteSomething && nudges < MAX_NUDGES) {
                nudges += 1;
                appendMessage({
                  id: newId(),
                  role: "user",
                  content: NUDGE,
                  hidden: true,
                  createdAt: Date.now(),
                });
                continue;
              }
              return;
            }

            // An aborted run leaves real changes behind; the message has to name them.
            const built = { steps: round, done: done.join(", ") };

            if (round === maxRounds) {
              patchMessage(assistantId, {
                content: text || errorText("ERR_CLIENT_ASSISTANT_TOOL_LIMIT", built),
                toolCalls: [],
              });
              return;
            }

            if (isRepeat(calls, seenCalls)) {
              patchMessage(assistantId, {
                content: text || errorText("ERR_CLIENT_ASSISTANT_TOOL_REPEAT", built),
                toolCalls: [],
              });
              return;
            }
            calls.forEach((call) => seenCalls.add(`${call.name}:${call.arguments}`));

            for (const call of calls) {
              const result = isMcpTool(call.name)
                ? await executeMcpTool(call.name, parseArguments(call.arguments), mcpContext)
                : await executeTool(call.name, call.arguments);
              if (call.name.startsWith("create_") && !result.failed) wroteSomething = true;
              if (result.changed) done.push(result.changed);
              appendActivity({
                id: call.id,
                name: call.name,
                display: result.display,
                failed: result.failed === true,
                at: Date.now(),
              });
              appendMessage({
                id: newId(),
                role: "tool",
                content: result.content,
                toolCallId: call.id,
                toolName: call.name,
                createdAt: Date.now(),
              });
            }
          }
        } catch (error) {
          if ((error as Error)?.name === "AbortError") return;
          const message = errorText(requestErrorCode(error));
          toast.error(message);
          // Also kept in the thread: the toast vanishes, scrolling back must still show why.
          patchActive((conversation) => ({
            ...conversation,
            messages: [
              ...conversation.messages.filter(
                (entry) => !(entry.role === "assistant" && !entry.content && !entry.reasoning),
              ),
              { id: newId(), role: "error" as const, content: message, createdAt: Date.now() },
            ],
          }));
        } finally {
          controller = null;
          set({ isStreaming: false });
        }
      };

      return {
        conversations: [first],
        activeId: first.id,
        isStreaming: false,

        send: async (text, projectId) => {
          const trimmed = text.trim();
          if (!trimmed || get().isStreaming) return;
          appendMessage({
            id: newId(),
            role: "user",
            content: trimmed,
            createdAt: Date.now(),
          });
          patchActive((conversation) => ({
            ...conversation,
            title: conversation.title || titleFrom(trimmed),
          }));
          await runTurn(projectId);
        },

        suggestField: async (fieldId, projectId) => {
          const field = assistantField(fieldId);
          if (!field || get().isStreaming) return;
          appendMessage({
            id: newId(),
            role: "user",
            content: fieldSuggestionPrompt(field.label, field.group),
            createdAt: Date.now(),
          });
          patchActive((conversation) => ({
            ...conversation,
            title: conversation.title || translate("assistant", "titleWrite", { label: field.label }),
          }));
          await runTurn(projectId);
        },

        stop: () => {
          controller?.abort();
          controller = null;
          cancelConfirmation();
          cancelChoice();
          set({ isStreaming: false });
        },

        clear: () =>
          patchActive((conversation) => ({
            ...conversation,
            messages: [],
            activity: [],
            usage: { prompt: 0, completion: 0, total: 0 },
          })),

        startConversation: () => {
          const conversation = emptyConversation();
          set((state) => ({
            conversations: [conversation, ...state.conversations],
            activeId: conversation.id,
          }));
          return conversation.id;
        },

        selectConversation: (id) => {
          controller?.abort();
          controller = null;
          cancelConfirmation();
          cancelChoice();
          set({ activeId: id, isStreaming: false });
        },

        removeConversation: (id) =>
          set((state) => {
            const rest = state.conversations.filter((conversation) => conversation.id !== id);
            const conversations = rest.length ? rest : [emptyConversation()];
            return {
              conversations,
              activeId: state.activeId === id ? conversations[0].id : state.activeId,
            };
          }),

        renameConversation: (id, title) =>
          set((state) => ({
            conversations: state.conversations.map((conversation) =>
              conversation.id === id ? { ...conversation, title } : conversation,
            ),
          })),
      };
    },
    {
      name: ASSISTANT_CHAT_STORAGE_KEY,
      // Tab-scoped like the data-type drafts (web-frontend#73): a conversation never outlives the tab on a shared machine.
      storage: createJSONStorage(() => sessionStorage),
      partialize: ({ conversations, activeId }) => ({ conversations, activeId }),
      // isStreaming is never restored: a reload kills the request, not the flag.
      merge: (persisted, current) => {
        const stored = persisted as Partial<ChatState> | undefined;
        if (!stored?.conversations?.length) return current;
        return {
          ...current,
          conversations: stored.conversations,
          activeId: stored.activeId ?? stored.conversations[0].id,
        };
      },
    },
  ),
);

export function useActiveConversation(): AssistantConversation {
  const conversations = useAssistantChat((state) => state.conversations);
  const activeId = useAssistantChat((state) => state.activeId);
  return conversations.find((conversation) => conversation.id === activeId) ?? conversations[0];
}
