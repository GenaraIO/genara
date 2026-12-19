"use client";

import { useState } from "react";
import { Cylinder, Globe } from "lucide-react";
import { Modal, Textbox, Tooltip } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import type { EnumKind, EnumResponse } from "@core/schemas/enum";
import { useEnumMutations } from "../../hooks";
import { buildEnumBody, buildMemberKey, collectEnumDraftIssues, type EnumDraft } from "../../model";
import { parsePastedValues } from "../../paste";
import KindSelect from "../KindSelect/KindSelect";
import PastePreview from "../PastePreview/PastePreview";
import styles from "../shared/dialog.module.scss";

type Props = {
  projectId: string;
  onClose: () => void;
  onCreated: (saved: EnumResponse) => void;
  onStandard: () => void;
  onImport: () => void;
  /** Whether any modelled column can still become an enum. */
  canImport: boolean;
};

/** A new enum: typed or pasted values cleaned up live, or a jump to a standard list or the database. */
export default function NewEnumDialog({
  projectId,
  onClose,
  onCreated,
  onStandard,
  onImport,
  canImport,
}: Props) {
  const t = useT("enum");
  const tCommon = useT("common");
  const { create } = useEnumMutations(projectId);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<EnumKind>("string");
  const [text, setText] = useState("");
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const [tried, setTried] = useState(false);

  const members = parsePastedValues(text, kind).filter((member) => !leftOut.includes(member.value));
  const draft: EnumDraft = {
    name,
    description,
    kind,
    members: members.map((member) => ({ key: buildMemberKey(), ...member, description: "" })),
  };
  const issues = collectEnumDraftIssues(draft);

  const submit = async () => {
    setTried(true);
    if (issues.length > 0) return;
    try {
      const saved = await create.mutateAsync(buildEnumBody(draft));
      onCreated(saved);
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_ENUM_SAVE_FAILED"));
    }
  };

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content className={styles.content}>
        <Modal.Header className={styles.header}>
          <div>
            <h2 className={styles.title}>{t("create.title")}</h2>
            <p className={styles.subtitle}>{t("create.subtitle")}</p>
          </div>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body className={styles.body}>
          <div className={styles.sources}>
            <span className={styles.sourcesLabel}>{t("create.startFrom")}</span>
            <button type="button" className="secondary-button small-button" onClick={onStandard}>
              <Globe size={13} aria-hidden />
              {t("create.fromStandard")}
            </button>
            {canImport ? (
              <button type="button" className="secondary-button small-button" onClick={onImport}>
                <Cylinder size={13} aria-hidden />
                {t("create.fromDatabase")}
              </button>
            ) : (
              <Tooltip>
                <Tooltip.Trigger>
                  <button type="button" className="secondary-button small-button" disabled>
                    <Cylinder size={13} aria-hidden />
                    {t("create.fromDatabase")}
                  </button>
                </Tooltip.Trigger>
                <Tooltip.Content>{t("list.fromDatabaseNone")}</Tooltip.Content>
              </Tooltip>
            )}
          </div>
          <div className={styles.pair}>
            <Textbox.Root label={t("create.name")}>
              <Textbox.InputWrapper className="input-secondary">
                <Textbox.Input
                  autoFocus
                  value={name}
                  placeholder={t("create.namePlaceholder")}
                  onChange={(event) => setName(event.target.value)}
                />
              </Textbox.InputWrapper>
            </Textbox.Root>
            <Textbox.Root label={t("create.description")} isOptionalLabel>
              <Textbox.InputWrapper className="input-secondary">
                <Textbox.Input
                  value={description}
                  placeholder={t("create.descriptionPlaceholder")}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </Textbox.InputWrapper>
            </Textbox.Root>
          </div>

          <KindSelect value={kind} onChange={setKind} />

          <Textbox.Root label={t("create.values")}>
            <p className={styles.hint}>{t("create.valuesHint")}</p>
            <Textbox.TextArea
              rows={5}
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

          {tried && issues.length > 0 && (
            <ul className={styles.issues} role="alert">
              {issues.map((code) => (
                <li key={code}>{errorText(code)}</li>
              ))}
            </ul>
          )}
        </Modal.Body>
        <Modal.Footer className={styles.footer}>
          <span className={styles.footnote}>{t("create.footnote")}</span>
          <button type="button" className="secondary-button medium-button" onClick={onClose}>
            {tCommon("action.cancel")}
          </button>
          <button
            type="button"
            className="cta-button medium-button"
            disabled={create.isPending}
            onClick={submit}>
            {create.isPending ? tCommon("action.saving") : t("create.submit")}
          </button>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
