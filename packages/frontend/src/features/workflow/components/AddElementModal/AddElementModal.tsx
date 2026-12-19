"use client";

import { Circle, Clock, Cog, Cylinder, Route, Server, User, Wrench, X } from "lucide-react";
import { Select, Textbox, useModalDialog, useModalDraft } from "@/components/ui";
import { useT } from "@/i18n";
import type {
  WorkflowElementType,
  WorkflowPalette,
  WorkflowPaletteEntry,
  WorkflowPosition,
} from "@core/schemas/workflow";
import type { NewWorkflowElement } from "../../doc";
import styles from "../WorkflowDialog/WorkflowDialog.module.scss";

const KINDS: { kind: WorkflowElementType; icon: typeof Route }[] = [
  { kind: "endpoint", icon: Route },
  { kind: "event", icon: Circle },
  { kind: "process", icon: Cog },
  { kind: "actor", icon: User },
  { kind: "database", icon: Cylinder },
  { kind: "cronJob", icon: Clock },
  { kind: "service", icon: Server },
  { kind: "externalTool", icon: Wrench },
];

const EVENT_TYPES = ["start", "intermediate", "end"] as const;

const ACTOR_NAME_MAX = 100;

// An endpoint key as the manifest takes it: letters, digits, dash and underscore, starting with a letter or digit, 1-60 chars.
const ENDPOINT_KEY = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/;

const toOptions = (entries: WorkflowPaletteEntry[]) =>
  entries.map((entry) => ({ label: entry.label, value: entry.id, group: entry.detail }));

interface AddElementModalProps {
  draftKey: string;
  palette: WorkflowPalette;
  position: WorkflowPosition;
  onAdd: (element: NewWorkflowElement) => void;
  onClose: () => void;
}

export default function AddElementModal({
  draftKey,
  palette,
  position,
  onAdd,
  onClose,
}: AddElementModalProps) {
  const t = useT("workflow");
  const draft = useModalDraft(draftKey);
  const discard = () => {
    draft.discard();
    onClose();
  };
  const [kind, setKind] = draft.field<WorkflowElementType>("kind", "endpoint");
  const [refId, setRefId] = draft.field("refId", "");
  const [eventType, setEventType] = draft.field("eventType", "start");
  const [endpointKey, setEndpointKey] = draft.field("endpointKey", "");
  const [actorName, setActorName] = draft.field("actorName", "");

  const entries = {
    endpoint: palette.endpoints,
    event: palette.events,
    process: palette.processes,
    database: palette.databases,
    service: palette.services,
    externalTool: palette.tools,
    cronJob: palette.cronJobs,
    actor: [],
  }[kind];

  const kindLabel = t(`kind.${kind}`);
  const canAdd =
    kind === "actor"
      ? actorName.trim().length > 0
      : kind === "externalTool"
        ? refId !== "" && ENDPOINT_KEY.test(endpointKey.trim() === "" ? "x" : endpointKey.trim())
        : refId !== "";

  const pickKind = (next: WorkflowElementType) => {
    setKind(next);
    setRefId("");
  };

  const handleAdd = () => {
    if (!canAdd) return;
    if (kind === "actor") onAdd({ type: "actor", name: actorName.trim(), position });
    else if (kind === "event") onAdd({ type: "event", refId, eventType, position });
    else if (kind === "externalTool") onAdd({ type: "externalTool", refId, ...(endpointKey.trim() ? { endpointKey: endpointKey.trim() } : {}), position });
    else onAdd({ type: kind, refId, position });
    discard();
  };

  const dialog = useModalDialog(onClose);

  return (
    <dialog className={styles.backdrop} aria-label={t("add.label")} {...dialog}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div>
            <p className={styles.eyebrow}>{t("add.eyebrow")}</p>
            <h2 className={styles.title}>{t("add.title")}</h2>
          </div>
          <button className={styles.closeButton} onClick={onClose} aria-label={t("close")}>
            <X size={16} />
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.kinds} role="group" aria-label={t("add.kind")}>
            {KINDS.map(({ kind: option, icon: Icon }) => (
              <button
                key={option}
                type="button"
                className={`${styles.kind} ${kind === option ? styles.kindActive : ""}`}
                aria-pressed={kind === option}
                onClick={() => pickKind(option)}>
                <Icon size={16} />
                {t(`kind.${option}`)}
              </button>
            ))}
          </div>

          {kind === "actor" ? (
            <Textbox.Root label={t("add.actorName")}>
              <Textbox.InputWrapper className="input-secondary">
                <Textbox.Input
                  placeholder={t("add.actorPlaceholder")}
                  value={actorName}
                  maxLength={ACTOR_NAME_MAX}
                  onChange={(e) => setActorName(e.target.value)}
                  autoFocus
                />
              </Textbox.InputWrapper>
              <Textbox.Counter limit={ACTOR_NAME_MAX} />
            </Textbox.Root>
          ) : entries.length === 0 ? (
            <p className={styles.empty}>{t(`empty.${kind}`)}</p>
          ) : (
            <Select.Root label={kindLabel}>
              <Select.Input
                ariaLabel={kindLabel}
                options={toOptions(entries)}
                value={refId}
                onValueChange={setRefId}
              />
            </Select.Root>
          )}

          {kind === "externalTool" && entries.length > 0 ? (
            <Textbox.Root label={t("add.endpointKey")}>
              <Textbox.InputWrapper className="input-secondary" hasError={endpointKey.trim() !== "" && !ENDPOINT_KEY.test(endpointKey.trim())}>
                <Textbox.Input
                  placeholder={t("add.endpointKeyPlaceholder")}
                  value={endpointKey}
                  maxLength={60}
                  onChange={(e) => setEndpointKey(e.target.value)}
                />
              </Textbox.InputWrapper>
            </Textbox.Root>
          ) : null}

          {kind === "event" && entries.length > 0 ? (
            <Select.Root label={t("add.eventType")}>
              <Select.Input
                ariaLabel={t("add.eventType")}
                options={EVENT_TYPES.map((value) => ({ value, label: t(`eventType.${value}`) }))}
                value={eventType}
                onValueChange={setEventType}
              />
            </Select.Root>
          ) : null}
        </div>

        <div className={styles.footer}>
          <span />
          <div className={styles.footerActions}>
            <button className="secondary-button medium-button" onClick={discard}>
              {t("cancel")}
            </button>
            <button className="cta-button medium-button" onClick={handleAdd} disabled={!canAdd}>
              {t("add.submit")}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
