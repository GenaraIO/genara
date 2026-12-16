"use client";

import { Modal, Textbox } from "@/components/ui";
import { AssistantFieldButton, useAssistantField } from "@/features/assistant";
import { useEntityForm } from "@/features/drafts";
import { translate, useT } from "@/i18n";
import { fieldLimits } from "@/utils/validation";
import { createWorkflowSchema, type WorkflowResponse } from "@/schemas/workflow";
import { useWorkflowMutations } from "../../hooks";

const LIMITS = fieldLimits(createWorkflowSchema.shape);
interface WorkflowModalProps {
  projectId: string;
  workflow?: WorkflowResponse;
  onClose: () => void;
  onSaved?: (workflow: WorkflowResponse) => void;
}

export default function WorkflowModal({ projectId, workflow, onClose, onSaved }: WorkflowModalProps) {
  const t = useT("workflow");
  const isEdit = Boolean(workflow);
  const { create, update } = useWorkflowMutations(projectId);
  const form = useEntityForm({
    draftKey: `workflow:${projectId}:${workflow?.id ?? "new"}`,
    onClose,
    failureCode: isEdit ? "ERR_CLIENT_WORKFLOW_UPDATE_FAILED" : "ERR_CLIENT_WORKFLOW_CREATE_FAILED",
  });
  const [name, setName] = form.draft.field("name", workflow?.name ?? "");
  const [description, setDescription] = form.draft.field("description", workflow?.description ?? "");

  useAssistantField({ id: "workflow.name", label: t("assistant.name"), group: t("assistant.group"), value: name, onChange: setName });
  useAssistantField({
    id: "workflow.description",
    label: t("assistant.description"),
    group: t("assistant.group"),
    description: t("assistant.descriptionHint"),
    value: description,
    onChange: setDescription,
    multiline: true,
  });

  const save = async () => {
    const data = { name: name.trim(), description: description.trim() || undefined };
    // A PATCH keeps what it does not receive, so an emptied description is sent empty.
    const saved = workflow
      ? await update.mutateAsync({ id: workflow.id, data: { ...data, description: description.trim() } })
      : await create.mutateAsync(data);
    onSaved?.(saved);
    return translate("workflow", isEdit ? "toast.saved" : "toast.created", { name: saved.name });
  };
  const canSave = name.trim() !== "" && !form.isSubmitting;

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content variant="entity" label={isEdit ? t("modal.editLabel") : t("modal.newLabel")}>
        <Modal.Header>
          <Modal.Heading eyebrow={isEdit ? t("modal.eyebrowEdit") : t("modal.eyebrowNew")}>
            {isEdit ? t("modal.titleEdit") : t("modal.titleNew")}
          </Modal.Heading>
          <Modal.Close />
        </Modal.Header>

        <Modal.Body>
          <Textbox.Root label={t("modal.name")} errorText={form.fieldErrors.name}>
            <Textbox.InputWrapper className="input-secondary" hasError={!!form.fieldErrors.name}>
              <Textbox.Input
                placeholder={t("modal.namePlaceholder")}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={!!form.fieldErrors.name}
                autoFocus
              />
            </Textbox.InputWrapper>
            <Textbox.Counter limit={LIMITS.name} />
          </Textbox.Root>
          <Textbox.Root label={t("modal.description")} isOptionalLabel errorText={form.fieldErrors.description}>
            <AssistantFieldButton fieldId="workflow.description" label={t("assistant.button")} />
            <Textbox.TextArea
              rows={4}
              className="input-secondary"
              placeholder={t("modal.descriptionPlaceholder")}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <Textbox.Counter limit={LIMITS.description} />
          </Textbox.Root>
        </Modal.Body>

        <Modal.Footer>
          <Modal.Actions>
            <button className="secondary-button medium-button" onClick={form.close}>
              {t("cancel")}
            </button>
            <button className="cta-button medium-button" onClick={() => form.submit(save)} disabled={!canSave}>
              {form.isSubmitting ? (isEdit ? t("saving") : t("creating")) : isEdit ? t("saveChanges") : t("create")}
            </button>
          </Modal.Actions>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
