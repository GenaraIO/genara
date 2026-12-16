import type { MODEL_PROVIDERS } from "../../../lib/model";

export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

export type ModelConnectionInput = {
  provider: ModelProvider;
  baseUrl: string;
  model: string;
  // Left out keeps the saved key; an empty text removes it.
  apiKey?: string;
};

// The key never comes back: only whether one is saved.
export type ModelConnectionResponse =
  | { configured: false; hasKey: false }
  | { configured: true; provider: string; baseUrl: string; model: string; hasKey: boolean; updatedAt: string };
