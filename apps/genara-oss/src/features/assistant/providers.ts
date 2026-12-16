import { translate } from "@/i18n";

export type AssistantProviderPreset = {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  needsKey: boolean;
  hint: string;
};

export const ASSISTANT_PROVIDERS: AssistantProviderPreset[] = [
  {
    id: "ollama",
    name: "Ollama",
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "qwen3:8b",
    needsKey: false,
    get hint() {
      return translate("assistant", "provider.ollama.hint");
    },
  },
  {
    id: "openai",
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "",
    needsKey: true,
    get hint() {
      return translate("assistant", "provider.openai.hint");
    },
  },
  {
    id: "anthropic",
    name: "Anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    model: "",
    needsKey: true,
    get hint() {
      return translate("assistant", "provider.anthropic.hint");
    },
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "",
    needsKey: true,
    get hint() {
      return translate("assistant", "provider.openrouter.hint");
    },
  },
  {
    id: "groq",
    name: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    model: "",
    needsKey: true,
    get hint() {
      return translate("assistant", "provider.groq.hint");
    },
  },
  {
    id: "mistral",
    name: "Mistral",
    baseUrl: "https://api.mistral.ai/v1",
    model: "",
    needsKey: true,
    get hint() {
      return translate("assistant", "provider.mistral.hint");
    },
  },
  {
    id: "custom",
    get name() {
      return translate("assistant", "provider.custom");
    },
    baseUrl: "https://",
    model: "",
    needsKey: false,
    get hint() {
      return translate("assistant", "provider.custom.hint");
    },
  },
];

export const presetById = (id: string): AssistantProviderPreset =>
  ASSISTANT_PROVIDERS.find((preset) => preset.id === id) ?? ASSISTANT_PROVIDERS[0];
