"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Modal, Textbox } from "@/components/ui";
import { useEntityForm } from "@/features/drafts";
import { translate, useT } from "@/i18n";
import type { ResourceResponse } from "@core/schemas/resource";
import { projectRef, ROUTES } from "@/utils/routes";
import { useResourceMutations } from "../../hooks";
import { DELETE_HINT, kindOf } from "../../kinds";
import DeleteDatabaseDialog from "../DeleteDatabaseDialog/DeleteDatabaseDialog";
import styles from "./DatabaseModal.module.scss";

type Props = { projectId: string; database: ResourceResponse; onClose: () => void };

/** Name and description of a database. Its tables, engine and the rest are on its own page. */
export default function DatabaseModal({ projectId, database, onClose }: Props) {
  const t = useT("database");
  const tCommon = useT("common");
  const { projectSlug } = useParams<{ projectSlug: string }>();
  const { update } = useResourceMutations(projectId, "databases");
  const form = useEntityForm({ draftKey: `database:${projectId}:${database.id}`, onClose, failureCode: "ERR_CLIENT_DATABASE_SAVE_FAILED" });
  const [name, setName] = form.draft.field("name", database.name);
  const [description, setDescription] = form.draft.field("description", database.description ?? "");

  const save = async () => {
    const saved = await update.mutateAsync({ id: database.id, data: { name: name.trim(), description: description.trim() || null } });
    return translate("database", "settings.saved", { name: saved.name });
  };

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content variant="entity" label={t("edit.title")}>
        <Modal.Header>
          <Modal.Heading eyebrow={t("edit.eyebrow")}>{t("edit.title")}</Modal.Heading>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body>
          <Link className={styles.page} href={ROUTES.projectDatabase(projectRef(projectSlug), database.id)}>
            {t("edit.open")}
          </Link>
          <Textbox.Root label={t("settings.name")} errorText={form.fieldErrors.name}>
            <Textbox.InputWrapper className="input-secondary" hasError={!!form.fieldErrors.name}>
              <Textbox.Input value={name} onChange={(event) => setName(event.target.value)} aria-invalid={!!form.fieldErrors.name} autoFocus />
            </Textbox.InputWrapper>
            <Textbox.Helper>{t("settings.nameHint")}</Textbox.Helper>
          </Textbox.Root>
          <Textbox.Root label={t("settings.description")} isOptionalLabel errorText={form.fieldErrors.description}>
            <Textbox.TextArea rows={4} className="input-secondary" value={description} onChange={(event) => setDescription(event.target.value)} />
          </Textbox.Root>
        </Modal.Body>
        <Modal.Footer>
          <Modal.Delete disabled={form.isSubmitting}>
            {(close) => (
              <DeleteDatabaseDialog projectId={projectId} kind="databases" resource={database} message={t(DELETE_HINT[kindOf(database)])} onClose={close} onDeleted={form.close} />
            )}
          </Modal.Delete>
          <Modal.Actions>
            <button type="button" className="secondary-button medium-button" onClick={form.close}>
              {tCommon("action.cancel")}
            </button>
            <button type="button" className="cta-button medium-button" onClick={() => form.submit(save)} disabled={!name.trim() || form.isSubmitting}>
              {form.isSubmitting ? tCommon("action.saving") : tCommon("action.saveChanges")}
            </button>
          </Modal.Actions>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
