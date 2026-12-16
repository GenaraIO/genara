"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { AlertTriangle, Bot, Check, Send, Settings2, Square, Trash2, X } from "lucide-react";
import { Checkbox, Textbox } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import { openSettings } from "@/store/settingsModalStore";
import { toast } from "@/store/toastStore";
import { fetchModels } from "../../chatClient";
import AssistantChoice from "../AssistantChoice";
import AssistantConfirm from "../AssistantConfirm";
import AssistantModeSwitch from "../AssistantModeSwitch";
import AssistantReasoning from "../AssistantReasoning";
import MessageContent from "../MessageContent";
import { formatTokens, usageLabel } from "../../usage";
import { MODEL_PROXY_URL, endpointHeaders, useAssistantConfig } from "../../config";
import { useModelConnection } from "@/features/model-connection";
import { useActiveConversation, useAssistantChat, useAssistantPanel } from "../../store";
import styles from "./AssistantPanel.module.scss";

type PanelContextValue = { projectId: string };

const PanelContext = createContext<PanelContextValue | undefined>(undefined);

function usePanelContext(): PanelContextValue {
  const context = useContext(PanelContext);
  if (!context) throw new Error("AssistantPanel parts must be used within AssistantPanel.Root");
  return context;
}

interface AssistantPanelRootProps {
  projectId: string;
  children: ReactNode;
}

const AssistantPanelRoot = ({ projectId, children }: AssistantPanelRootProps) => {
  const t = useT("assistant");
  return (
    <PanelContext.Provider value={{ projectId }}>
      <aside className={styles.panel} aria-label={t("panel.label")}>
        {children}
      </aside>
    </PanelContext.Provider>
  );
};

const AssistantPanelHeader = ({ children }: { children?: ReactNode }) => {
  const t = useT("assistant");
  const setOpen = useAssistantPanel((state) => state.setOpen);
  const clear = useAssistantChat((state) => state.clear);
  const hasMessages = useActiveConversation().messages.length > 0;

  return (
    <div className={styles.header}>
      <div className={styles.headerTitle}>
        <Bot size={16} />
        <span>{t("panel.title")}</span>
      </div>
      <div className={styles.headerActions}>
        <AssistantModeSwitch compact />
        {children}
        <button
          type="button"
          className={styles.iconButton}
          onClick={clear}
          disabled={!hasMessages}
          aria-label={t("panel.clear")}>
          <Trash2 size={15} />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          onClick={() => setOpen(false)}
          aria-label={t("panel.close")}>
          <X size={15} />
        </button>
      </div>
    </div>
  );
};

const AssistantPanelMessages = () => {
  const t = useT("assistant");
  const { messages, activity, usage } = useActiveConversation();
  const isStreaming = useAssistantChat((state) => state.isStreaming);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages, activity]);

  const visible = messages.filter(
    (message) =>
      message.role !== "tool" && (message.content || message.reasoning) && !message.hidden,
  );
  const last = visible.at(-1);

  return (
    <div className={styles.messages}>
      {visible.length === 0 && (
        <p className={styles.empty}>
          {t("panel.empty")}
        </p>
      )}
      {visible.map((message) => (
        <div
          key={message.id}
          className={`${styles.message} ${
            message.role === "user" ? styles.fromUser : styles.fromAssistant
          } ${message.role === "error" ? styles.failed : ""}`}>
          {message.reasoning && (
            <AssistantReasoning
              text={message.reasoning}
              durationMs={message.reasoningMs}
              isStreaming={isStreaming && message.id === last?.id && !message.content}
            />
          )}
          {message.content && <MessageContent text={message.content} />}
        </div>
      ))}
      {activity.length > 0 && (
        <ul className={styles.activity}>
          {activity.slice(-4).map((entry) => (
            <li key={`${entry.id}-${entry.at}`} className={entry.failed ? styles.failedRow : ""}>
              {entry.failed ? <AlertTriangle size={12} /> : <Check size={12} />}
              {entry.display}
            </li>
          ))}
        </ul>
      )}
      <AssistantChoice />
      <AssistantConfirm />
      {isStreaming && <div className={styles.typing} aria-live="polite" />}
      {usage?.total ? (
        <p className={styles.usage} title={usageLabel(usage)}>
          {t("tokensInChat", { count: formatTokens(usage.total) })}
        </p>
      ) : null}
      <div ref={bottom} />
    </div>
  );
};

const AssistantPanelComposer = () => {
  const t = useT("assistant");
  const { projectId } = usePanelContext();
  const [draft, setDraft] = useState("");
  const send = useAssistantChat((state) => state.send);
  const stop = useAssistantChat((state) => state.stop);
  const isStreaming = useAssistantChat((state) => state.isStreaming);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isStreaming || !draft.trim()) return;
    const text = draft;
    setDraft("");
    void send(text, projectId);
  };

  return (
    <form className={styles.composer} onSubmit={submit}>
      <Textbox.TextArea
        className={styles.composerInput}
        value={draft}
        placeholder={t("panel.placeholder")}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) submit(event);
        }}
      />
      {isStreaming ? (
        <button type="button" className={styles.sendButton} onClick={stop} aria-label={t("chat.stop")}>
          <Square size={15} />
        </button>
      ) : (
        <button
          type="submit"
          className={styles.sendButton}
          disabled={!draft.trim()}
          aria-label={t("chat.send")}>
          <Send size={15} />
        </button>
      )}
    </form>
  );
};

const AssistantPanelSettings = () => {
  const t = useT("assistant");
  const config = useAssistantConfig();
  const connection = useModelConnection().data;
  const [models, setModels] = useState<string[]>([]);
  const [isOpen, setIsOpen] = useState(false);

  const loadModels = async () => {
    try {
      setModels(await fetchModels(MODEL_PROXY_URL, endpointHeaders()));
    } catch {
      toast.error(errorText("ERR_CLIENT_ASSISTANT_MODELS_FAILED"));
    }
  };

  return (
    <>
      <button
        type="button"
        className={styles.iconButton}
        onClick={() => setIsOpen(!isOpen)}
        aria-label={t("panel.settings")}
        aria-expanded={isOpen}>
        <Settings2 size={15} />
      </button>
      {isOpen && (
        <div className={styles.settings}>
          <Textbox.Root label={t("panel.model")}>
            <Textbox.InputWrapper className="input-secondary">
              <Textbox.Input
                list="assistant-models"
                defaultValue={config.model}
                placeholder={connection?.configured ? connection.model : undefined}
                onBlur={(event) => config.update({ model: event.target.value.trim() })}
                onFocus={() => void loadModels()}
              />
            </Textbox.InputWrapper>
            <datalist id="assistant-models">
              {models.map((model) => (
                <option key={model} value={model} />
              ))}
            </datalist>
            <Textbox.Helper>{connection?.configured ? connection.baseUrl : t("panel.noConnection")}</Textbox.Helper>
          </Textbox.Root>

          <Checkbox className={styles.toggleRow}>
            <Checkbox.Input
              checked={config.shareProjectContext}
              onChange={(event) => config.update({ shareProjectContext: event.target.checked })}
            />
            <Checkbox.Indicator />
            <Checkbox.Label>{t("panel.share")}</Checkbox.Label>
          </Checkbox>

          <button
            type="button"
            className={styles.resetButton}
            onClick={() => {
              setIsOpen(false);
              openSettings("assistant");
            }}>
            {t("panel.changeAddress")}
          </button>

          <button type="button" className={styles.resetButton} onClick={config.reset}>
            {t("panel.reset")}
          </button>
        </div>
      )}
    </>
  );
};

AssistantPanelRoot.displayName = "AssistantPanel.Root";
AssistantPanelHeader.displayName = "AssistantPanel.Header";
AssistantPanelMessages.displayName = "AssistantPanel.Messages";
AssistantPanelComposer.displayName = "AssistantPanel.Composer";
AssistantPanelSettings.displayName = "AssistantPanel.Settings";

const AssistantPanel = Object.assign(AssistantPanelRoot, {
  Header: AssistantPanelHeader,
  Messages: AssistantPanelMessages,
  Composer: AssistantPanelComposer,
  Settings: AssistantPanelSettings,
});

export default AssistantPanel;
