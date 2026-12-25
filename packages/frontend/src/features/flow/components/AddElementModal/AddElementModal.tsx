"use client";

import { PALETTE_KEY } from "@/features/graph/palette";
import { Circle, Clock, Cog, Cylinder, Plus, Route, User, Wrench, X } from "lucide-react";
import { Select, Textbox, useModalDialog, useModalDraft } from "@/components/ui";
import { useT } from "@/i18n";
import { refKey } from "@genara-io/model";
import type { ElementTypeName, FlowPalette, FlowPosition, PaletteEntry } from "@core/schemas/flow";
import type { ElementRef } from "../../doc";
import styles from "../FlowDialog/FlowDialog.module.scss";

const KINDS: { kind: ElementTypeName; icon: typeof Route }[] = [
  { kind: "endpoint", icon: Route },
  { kind: "function", icon: Cog },
  { kind: "event", icon: Circle },
  { kind: "cronJob", icon: Clock },
  { kind: "database", icon: Cylinder },
  { kind: "externalTool", icon: Wrench },
  { kind: "actor", icon: User },
];

// An endpoint key as the manifest takes it: letters, digits, dash and underscore, starting with a letter or digit, 1-60 chars.
const ENDPOINT_KEY = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/;

// Endpoints and functions are grouped by their service; the rest by what they are.
const toOptions = (entries: PaletteEntry[], grouped: boolean) =>
  [...entries]
    .sort((a, b) => (grouped ? (a.detail ?? "").localeCompare(b.detail ?? "") : 0) || a.label.localeCompare(b.label))
    .map((entry) => ({ label: entry.label, value: entry.id, ...(grouped && entry.detail ? { group: entry.detail } : {}) }));

interface AddElementModalProps {
  draftKey: string;
  palette: FlowPalette;
  position: FlowPosition;
  /** The refs the flow already shows, by refKey: adding one again shows it apart. */
  present: ReadonlySet<string>;
  onAdd: (ref: ElementRef, position: FlowPosition) => void;
  /** Asks for an element of this kind that the project does not have yet. */
  onCreate: (kind: ElementTypeName) => void;
  onClose: () => void;
}

export default function AddElementModal({ draftKey, palette, position, present, onAdd, onCreate, onClose }: AddElementModalProps) {
  const t = useT("flow");
  const draft = useModalDraft(draftKey);
  const discard = () => {
    draft.discard();
    onClose();
  };
  const [kind, setKind] = draft.field<ElementTypeName>("kind", "endpoint");
  const [refId, setRefId] = draft.field("refId", "");
  const [endpointKey, setEndpointKey] = draft.field("endpointKey", "");

  const entries = palette[PALETTE_KEY[kind]];
  const grouped = kind === "endpoint" || kind === "function";
  const kindLabel = t(`kind.${kind}`);
  const key = kind === "externalTool" ? endpointKey.trim() : "";
  const keyInvalid = key !== "" && !ENDPOINT_KEY.test(key);
  const canAdd = refId !== "" && !keyInvalid;
  const ref: ElementRef = { type: kind, id: refId, ...(key ? { endpointKey: key } : {}) };
  const alreadyShown = refId !== "" && present.has(refKey(ref));

  const pickKind = (next: ElementTypeName) => {
    setKind(next);
    setRefId("");
  };

  const handleAdd = () => {
    if (!canAdd) return;
    onAdd(ref, position);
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

          {entries.length === 0 ? (
            <p className={styles.empty}>{t(`empty.${kind}`)}</p>
          ) : (
            <Select.Root label={kindLabel}>
              <Select.Input ariaLabel={kindLabel} options={toOptions(entries, grouped)} value={refId} onValueChange={setRefId}>
                <Select.Search placeholder={t("add.search")} />
                <Select.Options />
              </Select.Input>
            </Select.Root>
          )}

          <div>
            <button type="button" className="secondary-button small-button" onClick={() => onCreate(kind)}>
              <Plus size={14} /> {t(`new.${kind}`)}
            </button>
          </div>

          {kind === "externalTool" && entries.length > 0 ? (
            <Textbox.Root label={t("add.endpointKey")}>
              <Textbox.InputWrapper className="input-secondary" hasError={keyInvalid}>
                <Textbox.Input
                  placeholder={t("add.endpointKeyPlaceholder")}
                  value={endpointKey}
                  maxLength={60}
                  onChange={(e) => setEndpointKey(e.target.value)}
                />
              </Textbox.InputWrapper>
            </Textbox.Root>
          ) : null}

          {alreadyShown ? <Textbox.Helper>{t("add.apart")}</Textbox.Helper> : null}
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
