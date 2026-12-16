export { default as AssistantChat } from "./components/AssistantChat";
export { default as AssistantChoice } from "./components/AssistantChoice";
export { default as AssistantDock } from "./components/AssistantDock";
export { default as AssistantFieldButton } from "./components/AssistantFieldButton";
export { default as AssistantModeSwitch } from "./components/AssistantModeSwitch";
export { default as AssistantPanel } from "./components/AssistantPanel";
export { default as AssistantSettings } from "./components/AssistantSettings";

export { useAssistantField } from "./fieldRegistry";
export { useAssistantScope } from "./scope";
export {
  useActiveConversation,
  useAssistantChat,
  useAssistantPanel,
} from "./store";
export {
  useActiveEndpoint,
  useAssistantConfig,
  useAssistantEnabled,
  useAssistantMode,
} from "./config";
export { useMcpConfigs, useMcpServers, type McpServerConfig } from "./mcpConfig";

export type {
  AssistantConfig,
  AssistantEndpoint,
  AssistantConversation,
  AssistantMode,
  AssistantField,
  AssistantMessage,
} from "./types";
