"use client";

import { useState } from "react";
import { Modal, Textbox } from "@/components/ui";
import { useT } from "@/i18n";
import type { EnumKind } from "@core/schemas/enum";
import { parsePastedValues, type PastedMember } from "../../paste";
import PastePreview from "../PastePreview/PastePreview";
import styles from "../shared/dialog.module.scss";

type Props = {
  kind: EnumKind;
  /** The values the enum already has: a paste skips them. */
  taken: string[];
  onAdd: (members: PastedMember[]) => void;
  onClose: () => void;
};

/** A longer list pasted into an existing enum, previewed before it is appended. */
export default function PasteValuesDialog({ kind, taken, onAdd, onClose }: Props) {
  const t = useT("enum");
  const tCommon = useT("common");
  const [text, setText] = useState("");
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const members = parsePastedValues(text, kind, taken).filter(
    (member) => !leftOut.includes(member.value),
  );

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content className={styles.content}>
        <Modal.Header className={styles.header}>
          <div>
            <h2 className={styles.title}>{t("paste.title")}</h2>
            <p className={styles.subtitle}>{t("paste.subtitle")}</p>
          </div>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body className={styles.body}>
          <Textbox.Root label={t("create.values")}>
            <p className={styles.hint}>{t("create.valuesHint")}</p>
            <Textbox.TextArea
              autoFocus
              rows={6}
              className={`input-secondary ${styles.values}`}
              value={text}
              placeholder={t("create.valuesPlaceholder")}
              onChange={(event) => setText(event.target.value)}
            />
          </Textbox.Root>
          <PastePreview
            kind={kind}
            members={members}
            onLeaveOut={(value) => setLeftOut([...leftOut, value])}
          />
        </Modal.Body>
        <Modal.Footer className={styles.footer}>
          <span className={styles.footnote} />
          <button type="button" className="secondary-button medium-button" onClick={onClose}>
            {tCommon("action.cancel")}
          </button>
          <button
            type="button"
            className="cta-button medium-button"
            disabled={members.length === 0}
            onClick={() => onAdd(members)}>
            {t("paste.submit", { count: members.length })}
          </button>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
