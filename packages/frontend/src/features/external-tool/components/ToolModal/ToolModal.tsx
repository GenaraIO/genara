"use client";

import { Modal, Textbox } from "@/components/ui";
import { useEntityForm } from "@/features/drafts";
import { translate, useT } from "@/i18n";
import type { ExternalToolResponse } from "@core/schemas/external-tool";
import { useExternalToolMutations } from "../../hooks";
import DeleteToolDialog from "../DeleteToolDialog/DeleteToolDialog";

type Props = {
  projectId: string;
  tool?: ExternalToolResponse;
  onClose: () => void;
  onCreated?: (tool: ExternalToolResponse) => void;
  onDeleted?: () => void;
};

export default function ToolModal({ projectId, tool, onClose, onCreated, onDeleted }: Props) {
  const t = useT("pages");
  const tCommon = useT("common");
  const isEdit = Boolean(tool);
  const { create, update } = useExternalToolMutations(projectId);
  const form = useEntityForm({
    draftKey: `tool:${projectId}:${tool?.id ?? "new"}`,
    onClose,
    failureCode: "ERR_CLIENT_EXTERNAL_TOOL_SAVE_FAILED",
  });
  const [name, setName] = form.draft.field("name", tool?.name ?? "");
  const [description, setDescription] = form.draft.field("description", tool?.description ?? "");

  const save = async () => {
    const data = { name: name.trim(), description: description.trim() || null };
    if (tool) {
      await update.mutateAsync({ id: tool.id, data });
      return translate("pages", "tools.saved", { name: data.name });
    }
    const created = await create.mutateAsync(data);
    onCreated?.(created);
    return translate("pages", "tools.created", { name: created.name });
  };
  const canSave = name.trim() !== "" && !form.isSubmitting;
  const title = isEdit ? t("tools.modalTitleEdit") : t("tools.modalTitle");

  return (
    <Modal open onOpenChange={(open) => !open && form.close()}>
      <Modal.Content variant="entity" label={title}>
        <Modal.Header>
          <Modal.Heading eyebrow={isEdit ? t("tools.eyebrowEdit") : t("tools.eyebrowNew")}>{title}</Modal.Heading>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body>
          <Textbox.Helper>{t("tools.modalHint")}</Textbox.Helper>
          <Textbox.Root label={t("tools.modalName")} errorText={form.fieldErrors.name}>
            <Textbox.InputWrapper className="input-secondary" hasError={!!form.fieldErrors.name}>
              <Textbox.Input
                placeholder={t("tools.modalPlaceholder")}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={!!form.fieldErrors.name}
                autoFocus
              />
            </Textbox.InputWrapper>
          </Textbox.Root>
          <Textbox.Root label={t("tools.modalDescription")} isOptionalLabel errorText={form.fieldErrors.description}>
            <Textbox.TextArea
              rows={5}
              className="input-secondary"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Textbox.Root>
        </Modal.Body>
        <Modal.Footer>
          {tool && (
            <Modal.Delete disabled={form.isSubmitting}>
              {(close) => (
              <DeleteToolDialog
                projectId={projectId}
                tool={tool}
                onClose={close}
                onDeleted={() => {
                  form.close();
                  onDeleted?.();
                }}
              />
            )}
            </Modal.Delete>
          )}
          <Modal.Actions>
            <button type="button" className="secondary-button medium-button" onClick={form.close}>
              {tCommon("action.cancel")}
            </button>
            <button type="button" className="cta-button medium-button" onClick={() => form.submit(save)} disabled={!canSave}>
              {form.isSubmitting
                ? isEdit ? t("tools.saving") : tCommon("action.creating")
                : isEdit ? t("tools.saveChanges") : tCommon("action.create")}
            </button>
          </Modal.Actions>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
