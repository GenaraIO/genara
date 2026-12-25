"use client";

import { Modal, Textbox } from "@/components/ui";
import { useEntityForm } from "@/features/drafts";
import { translate, useT } from "@/i18n";
import { fieldLimits } from "@/utils/validation";
import { createFlowSchema, type FlowResponse } from "@core/schemas/flow";
import type { ElementRef } from "../../doc";
import { useFlowMutations } from "../../hooks";

const LIMITS = fieldLimits(createFlowSchema.shape);
interface FlowModalProps {
  projectId: string;
  flow?: FlowResponse;
  /** The element a new flow starts with. */
  shows?: ElementRef;
  onClose: () => void;
  onSaved?: (flow: FlowResponse) => void;
}

export default function FlowModal({ projectId, flow, shows, onClose, onSaved }: FlowModalProps) {
  const t = useT("flow");
  const isEdit = Boolean(flow);
  const { create, update } = useFlowMutations(projectId);
  const form = useEntityForm({
    draftKey: `flow:${projectId}:${flow?.id ?? "new"}`,
    onClose,
    failureCode: isEdit ? "ERR_CLIENT_FLOW_UPDATE_FAILED" : "ERR_CLIENT_FLOW_CREATE_FAILED",
  });
  const [name, setName] = form.draft.field("name", flow?.name ?? "");
  const [description, setDescription] = form.draft.field("description", flow?.description ?? "");

  const save = async () => {
    const data = { name: name.trim(), description: description.trim() || undefined };
    // A PATCH keeps what it does not receive, so an emptied description is sent empty.
    const saved = flow
      ? await update.mutateAsync({ id: flow.id, data: { ...data, description: description.trim() } })
      : await create.mutateAsync({ data, shows });
    onSaved?.(saved);
    return translate("flow", isEdit ? "toast.saved" : "toast.created", { name: saved.name });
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
