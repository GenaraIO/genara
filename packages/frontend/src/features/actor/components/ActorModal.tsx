"use client";

import { Modal, Textbox } from "@/components/ui";
import { useEntityForm } from "@/features/drafts";
import { translate, useT } from "@/i18n";
import type { ActorResponse } from "@core/schemas/connection";
import { useActorMutations } from "../hooks";
import DeleteActorDialog from "./DeleteActorDialog";

type Props = { projectId: string; actor?: ActorResponse; onClose: () => void; onCreated?: (actor: ActorResponse) => void };

/** A role actor: a caller whose verified token carries the role. The role defaults to the name. */
export default function ActorModal({ projectId, actor, onClose, onCreated }: Props) {
  const t = useT("connection");
  const isEdit = Boolean(actor);
  const { create, update } = useActorMutations(projectId);
  const form = useEntityForm({ draftKey: `actor:${projectId}:${actor?.id ?? "new"}`, onClose, failureCode: "ERR_CLIENT_ACTOR_SAVE_FAILED" });
  const [name, setName] = form.draft.field("name", actor?.name ?? "");
  const [role, setRole] = form.draft.field("role", actor?.identity.role ?? "");
  const [description, setDescription] = form.draft.field("description", actor?.description ?? "");

  const save = async () => {
    const data = { name: name.trim(), ...(role.trim() ? { role: role.trim() } : {}) };
    if (actor) {
      await update.mutateAsync({ id: actor.id, data: { ...data, description: description.trim() || null } });
    } else {
      const created = await create.mutateAsync({ ...data, ...(description.trim() ? { description: description.trim() } : {}) });
      onCreated?.(created);
    }
    return translate("connection", isEdit ? "actors.saved" : "actors.created", { name: data.name });
  };
  const title = t(isEdit ? "actors.editTitle" : "actors.newTitle");

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content variant="entity" label={title}>
        <Modal.Header>
          <Modal.Heading eyebrow={t("actors.eyebrow")}>{title}</Modal.Heading>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body>
          <Textbox.Root label={t("actors.name")} errorText={form.fieldErrors.name}>
            <Textbox.InputWrapper className="input-secondary" hasError={!!form.fieldErrors.name}>
              <Textbox.Input placeholder={t("actors.namePlaceholder")} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoFocus />
            </Textbox.InputWrapper>
          </Textbox.Root>
          <Textbox.Root label={t("actors.role")} isOptionalLabel errorText={form.fieldErrors.role}>
            <Textbox.InputWrapper className="input-secondary" hasError={!!form.fieldErrors.role}>
              <Textbox.Input placeholder={name.trim() || t("actors.rolePlaceholder")} value={role} onChange={(e) => setRole(e.target.value)} />
            </Textbox.InputWrapper>
            <Textbox.Helper>{t("actors.roleHelper")}</Textbox.Helper>
          </Textbox.Root>
          <Textbox.Root label={t("actors.description")} isOptionalLabel>
            <Textbox.TextArea rows={3} className="input-secondary" value={description} onChange={(e) => setDescription(e.target.value)} />
          </Textbox.Root>
        </Modal.Body>
        <Modal.Footer>
          {actor && (
            <Modal.Delete disabled={form.isSubmitting}>
              {(close) => <DeleteActorDialog projectId={projectId} actor={actor} onClose={close} onDeleted={form.close} />}
            </Modal.Delete>
          )}
          <Modal.Actions>
            <button className="secondary-button medium-button" onClick={form.close}>
              {t("cancel")}
            </button>
            <button className="cta-button medium-button" onClick={() => form.submit(save)} disabled={!name.trim() || form.isSubmitting}>
              {form.isSubmitting ? t("saving") : t(isEdit ? "actors.save" : "actors.create")}
            </button>
          </Modal.Actions>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
