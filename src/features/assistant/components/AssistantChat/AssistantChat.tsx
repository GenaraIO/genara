"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Bot,
  MessageSquarePlus,
  Send,
  Square,
  Trash2,
  Wrench,
} from "lucide-react";
import { Textbox } from "@/components/ui";
import { useT } from "@/i18n";
import { useActiveConversation, useAssistantChat } from "../../store";
import { useActiveEndpoint } from "../../config";
import { formatTokens, usageLabel } from "../../usage";
import AssistantChoice from "../AssistantChoice";
import AssistantConfirm from "../AssistantConfirm";
import AssistantModeSwitch from "../AssistantModeSwitch";
import AssistantReasoning from "../AssistantReasoning";
import MessageContent from "../MessageContent";
import type { AssistantMessage } from "../../types";
import styles from "./AssistantChat.module.scss";

const SUGGESTIONS = ["suggestion.1", "suggestion.2", "suggestion.3", "suggestion.4"] as const;

const AssistantChatThreads = () => {
  const t = useT("assistant");
  const conversations = useAssistantChat((state) => state.conversations);
  const activeId = useAssistantChat((state) => state.activeId);
  const select = useAssistantChat((state) => state.selectConversation);
  const start = useAssistantChat((state) => state.startConversation);
  const remove = useAssistantChat((state) => state.removeConversation);

  return (
    <div className={styles.threads}>
      <button type="button" className={styles.newThread} onClick={() => start()}>
        <MessageSquarePlus size={15} />
        {t("chat.new")}
      </button>
      <ul className={styles.threadList}>
        {conversations.map((conversation) => (
          <li key={conversation.id}>
            <button
              type="button"
              className={`${styles.threadItem} ${
                conversation.id === activeId ? styles.threadActive : ""
              }`}
              onClick={() => select(conversation.id)}>
              <span className={styles.threadTitle}>{conversation.title || t("chat.new")}</span>
              {conversation.usage?.total ? (
                <span className={styles.threadTokens}>
                  {formatTokens(conversation.usage.total)}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              className={styles.threadRemove}
              onClick={() => remove(conversation.id)}
              aria-label={t("chat.delete")}>
              <Trash2 size={13} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

const AssistantChatTurn = ({
  message,
  isLast,
  isStreaming,
  activity,
}: {
  message: AssistantMessage;
  isLast: boolean;
  isStreaming: boolean;
  activity: { id: string; display: string; failed: boolean; at: number }[];
}) => {
  const t = useT("assistant");
  if (message.role === "user") {
    return (
      <article className={styles.turnUser}>
        <div className={styles.userBubble}>{message.content}</div>
      </article>
    );
  }

  const thinking = isLast && isStreaming && !message.content;

  return (
    <article className={`${styles.turn} ${message.role === "error" ? styles.turnFailed : ""}`}>
      {message.role === "error" && (
        <div className={styles.errorBadge}>
          <AlertTriangle size={14} />
        </div>
      )}
      <div className={styles.turnBody}>
        {message.reasoning && (
          <AssistantReasoning
            text={message.reasoning}
            durationMs={message.reasoningMs}
            isStreaming={thinking}
          />
        )}
        {message.content && <MessageContent text={message.content} />}
        {activity.length > 0 && (
          <ul className={styles.toolList}>
            {activity.map((entry) => (
              <li
                key={`${entry.id}-${entry.at}`}
                className={entry.failed ? styles.toolFailed : ""}>
                {entry.failed ? <AlertTriangle size={12} /> : <Wrench size={12} />}
                {entry.display}
              </li>
            ))}
          </ul>
        )}
        {message.usage && (
          <div className={styles.turnMeta} title={usageLabel(message.usage)}>
            {t("tokens", { count: formatTokens(message.usage.total) })}
          </div>
        )}
      </div>
    </article>
  );
};

const AssistantChatMessages = ({ projectId }: { projectId: string }) => {
  const t = useT("assistant");
  const { messages, activity } = useActiveConversation();
  const isStreaming = useAssistantChat((state) => state.isStreaming);
  const send = useAssistantChat((state) => state.send);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages, activity]);

  const visible = messages.filter(
    (message) =>
      message.role !== "tool" && (message.content || message.reasoning) && !message.hidden,
  );
  const activityFor = (index: number) => (index === visible.length - 1 ? activity.slice(-12) : []);
  // The empty assistant message is appended before the first token; the dots stand in for it.
  const pending = messages.at(-1);
  const waiting =
    isStreaming && pending?.role === "assistant" && !pending.content && !pending.reasoning;

  if (visible.length === 0) {
    return (
      <div className={styles.welcome}>
        <div className={styles.welcomeIcon}>
          <Bot size={26} />
        </div>
        <h1 className={styles.welcomeTitle}>{t("chat.welcomeTitle")}</h1>
        <p className={styles.welcomeLead}>
          {t("chat.welcomeLead")}
        </p>
        <div className={styles.suggestions}>
          {SUGGESTIONS.map((key) => (
            <button
              key={key}
              type="button"
              className={styles.suggestion}
              onClick={() => void send(t(key), projectId)}>
              {t(key)}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.messages}>
      {visible.map((message, index) => (
        <AssistantChatTurn
          key={message.id}
          message={message}
          isLast={index === visible.length - 1}
          isStreaming={isStreaming}
          activity={activityFor(index)}
        />
      ))}
      <div className={styles.confirm}>
        <AssistantChoice />
        <AssistantConfirm />
      </div>
      {waiting && (
        <div className={styles.turn}>
          <div className={styles.typing} aria-live="polite" aria-label={t("chat.answering")}>
            <span />
            <span />
            <span />
          </div>
        </div>
      )}
      <div ref={bottom} />
    </div>
  );
};

const AssistantChatComposer = ({ projectId }: { projectId: string }) => {
  const t = useT("assistant");
  const [draft, setDraft] = useState("");
  const send = useAssistantChat((state) => state.send);
  const stop = useAssistantChat((state) => state.stop);
  const isStreaming = useAssistantChat((state) => state.isStreaming);
  const model = useActiveEndpoint().model;
  const usage = useActiveConversation().usage;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isStreaming || !draft.trim()) return;
    const text = draft;
    setDraft("");
    void send(text, projectId);
  };

  return (
    <form className={styles.composer} onSubmit={submit}>
      <div className={styles.composerBox}>
        <Textbox.TextArea
          className={styles.composerInput}
          value={draft}
          placeholder={t("chat.placeholder")}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) submit(event);
          }}
        />
        {isStreaming ? (
          <button type="button" className={styles.sendButton} onClick={stop} aria-label={t("chat.stop")}>
            <Square size={16} />
          </button>
        ) : (
          <button
            type="submit"
            className={styles.sendButton}
            disabled={!draft.trim()}
            aria-label={t("chat.send")}>
            <Send size={16} />
          </button>
        )}
      </div>
      <div className={styles.composerFooter}>
        <AssistantModeSwitch />
        <span className={styles.composerNote}>
          {usage?.total ? (
            <span className={styles.tokenCount} title={usageLabel(usage)}>
              {t("tokensInChat", { count: formatTokens(usage.total) })}
            </span>
          ) : null}
          <span>{t("chat.runsLocal", { model })}</span>
        </span>
      </div>
    </form>
  );
};

const AssistantChatRoot = ({ projectId }: { projectId: string }) => (
  <div className={styles.layout}>
    <AssistantChatThreads />
    <div className={styles.main}>
      <AssistantChatMessages projectId={projectId} />
      <AssistantChatComposer projectId={projectId} />
    </div>
  </div>
);

AssistantChatRoot.displayName = "AssistantChat.Root";
AssistantChatThreads.displayName = "AssistantChat.Threads";
AssistantChatMessages.displayName = "AssistantChat.Messages";
AssistantChatComposer.displayName = "AssistantChat.Composer";

const AssistantChat = Object.assign(AssistantChatRoot, {
  Threads: AssistantChatThreads,
  Messages: AssistantChatMessages,
  Composer: AssistantChatComposer,
});

export default AssistantChat;
