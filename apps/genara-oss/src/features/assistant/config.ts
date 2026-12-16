"use client";

import { useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { translate } from "@/i18n";
import type { AssistantConfig, AssistantEndpoint, AssistantMode } from "./types";

export const ASSISTANT_CONFIG_STORAGE_KEY = "assistant-config";

// The proxy of this program: it holds the key and forwards to the saved model address.
export const MODEL_PROXY_URL = "/api/model/v1";

export const ASSISTANT_DEFAULTS: AssistantConfig = {
  enabled: true,
  model: "",
  thinking: false,
  temperature: 0.2,
  // Auto mode uses this in full; the other modes cap themselves at 20.
  maxToolRounds: 40,
  shareProjectContext: true,
  // Manual by default: project text can talk a model into a create, so auto must be opted into.
  mode: "manual",
};

type ConfigState = AssistantConfig & {
  update: (patch: Partial<AssistantConfig>) => void;
  reset: () => void;
};

type StoredEndpoint = { id?: string; model?: string; thinking?: boolean; maxTokens?: number };
type StoredConfig = Partial<AssistantConfig> & { endpoints?: StoredEndpoint[]; activeEndpointId?: string };

// Version 3 kept a list of browser endpoints with keys; only the model, thinking and limit of the active one carry over, keys are dropped.
export const migrateStored = (persisted: unknown): Partial<AssistantConfig> => {
  const { endpoints, activeEndpointId, ...rest } = (persisted ?? {}) as StoredConfig;
  const active = endpoints?.find((entry) => entry.id === activeEndpointId) ?? endpoints?.[0];
  return {
    ...rest,
    ...(active?.model ? { model: active.model } : {}),
    ...(active?.thinking !== undefined ? { thinking: active.thinking } : {}),
    ...(active?.maxTokens ? { maxTokens: active.maxTokens } : {}),
  };
};

export const useAssistantConfig = create<ConfigState>()(
  persist(
    (set) => ({
      ...ASSISTANT_DEFAULTS,
      update: (patch) => set(patch),
      reset: () => set({ ...ASSISTANT_DEFAULTS }),
    }),
    {
      name: ASSISTANT_CONFIG_STORAGE_KEY,
      version: 4,
      migrate: (persisted) => ({ ...ASSISTANT_DEFAULTS, ...migrateStored(persisted) }),
      partialize: ({ enabled, model, thinking, maxTokens, temperature, maxToolRounds, shareProjectContext, mode }) => ({
        enabled,
        model,
        thinking,
        maxTokens,
        temperature,
        maxToolRounds,
        shareProjectContext,
        mode,
      }),
    },
  ),
);

const buildEndpoint = ({ model, thinking, maxTokens }: Pick<AssistantConfig, "model" | "thinking" | "maxTokens">): AssistantEndpoint => ({
  id: "server",
  name: translate("assistant", "provider.server"),
  baseUrl: MODEL_PROXY_URL,
  model,
  thinking,
  maxTokens,
});

export function activeEndpoint(): AssistantEndpoint {
  return buildEndpoint(useAssistantConfig.getState());
}

export function useActiveEndpoint(): AssistantEndpoint {
  const model = useAssistantConfig((state) => state.model);
  const thinking = useAssistantConfig((state) => state.thinking);
  const maxTokens = useAssistantConfig((state) => state.maxTokens);
  return useMemo(() => buildEndpoint({ model, thinking, maxTokens }), [model, thinking, maxTokens]);
}

export function useAssistantMode(): AssistantMode {
  return useAssistantConfig((state) => state.mode);
}

export function useAssistantEnabled(): boolean {
  return useAssistantConfig((state) => state.enabled);
}

// Only the content type: the proxy adds the key on the server.
export function endpointHeaders(): Record<string, string> {
  return { "Content-Type": "application/json" };
}

export function chatCompletionsUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
}

export function modelsUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/models`;
}
