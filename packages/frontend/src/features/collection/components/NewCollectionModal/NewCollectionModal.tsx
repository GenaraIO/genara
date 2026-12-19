"use client";

import { useState } from "react";
import { Modal, Textbox } from "@/components/ui";
import { errorText, translate, useT } from "@/i18n";
import { COLLECTION_NAME_PATTERN, type CollectionResponse } from "@core/schemas/collection";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useCollectionMutations } from "../../hooks";
import styles from "./NewCollectionModal.module.scss";

type Props = { projectId: string; databaseId: string; takenNames: string[]; onCancel: () => void; onCreated: (collection: CollectionResponse) => void };

export default function NewCollectionModal({ projectId, databaseId, takenNames, onCancel, onCreated }: Props) {
  const t = useT("collection");
  const { create } = useCollectionMutations(projectId);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [nameError, setNameError] = useState<string>();

  const submit = async () => {
    const trimmed = name.trim();
    if (!COLLECTION_NAME_PATTERN.test(trimmed)) return setNameError(errorText("ERR_CLIENT_COLLECTION_NAME_INVALID"));
    if (takenNames.includes(trimmed)) return setNameError(errorText("ERR_CLIENT_COLLECTION_NAME_TAKEN"));
    try {
      const created = await create.mutateAsync({
        databaseId,
        name: trimmed,
        description: description.trim() || null,
        timestamps: true,
        fields: [],
        indexes: [],
      });
      toast.success(translate("collection", "created", { name: created.name }));
      onCreated(created);
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_COLLECTION_SAVE_FAILED"));
    }
  };

  return (
    <Modal open onOpenChange={(open) => !open && onCancel()}>
      <Modal.Content className={styles.content}>
        <Modal.Header>
          <h2 className={styles.title}>{t("new.title")}</h2>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body className={styles.body}>
          <Textbox.Root label={t("name")} errorText={nameError}>
            <Textbox.InputWrapper className="input-secondary" hasError={!!nameError}>
              <Textbox.Input placeholder={t("new.placeholder")} value={name} autoFocus onChange={(e) => setName(e.target.value)} />
            </Textbox.InputWrapper>
            <Textbox.Helper>{t("new.helper")}</Textbox.Helper>
          </Textbox.Root>
          <Textbox.Root label={t("description")} isOptionalLabel>
            <Textbox.TextArea rows={2} className="input-secondary" value={description} onChange={(e) => setDescription(e.target.value)} />
          </Textbox.Root>
        </Modal.Body>
        <Modal.Footer className={styles.footer}>
          <button type="button" className="secondary-button medium-button" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="button" className="cta-button medium-button" onClick={submit} disabled={!name.trim() || create.isPending}>
            {create.isPending ? t("creating") : t("create")}
          </button>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
