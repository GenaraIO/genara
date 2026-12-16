"use client";

import { Modal, Select, Textbox } from "@/components/ui";
import { AssistantFieldButton, useAssistantField } from "@/features/assistant";
import { useDataTypes } from "@/features/data-type";
import { useEntityForm } from "@/features/drafts";
import { translate, useT } from "@/i18n";
import { createEventSchema } from "@/schemas/event";
import { fieldLimits } from "@/utils/validation";
import { useEventMutations } from "../../hooks";
import type { EventResponse } from "../../types";

const LIMITS = fieldLimits(createEventSchema.shape);

interface Props {
  projectId: string;
  event?: EventResponse;
  onClose: () => void;
}

export default function EventModal({ projectId, event, onClose }: Props) {
  const t = useT("event");
  const isEdit = Boolean(event);
  const { create, update } = useEventMutations(projectId);
  const { data: dataTypes = [] } = useDataTypes(projectId);
  const form = useEntityForm({
    draftKey: `event:${projectId}:${event?.id ?? "new"}`,
    onClose,
    failureCode: isEdit ? "ERR_CLIENT_EVENT_UPDATE_FAILED" : "ERR_CLIENT_EVENT_CREATE_FAILED",
  });
  const [name, setName] = form.draft.field("name", event?.name ?? "");
  const [description, setDescription] = form.draft.field("description", event?.description ?? "");
  const [payloadDataTypeId, setPayloadDataTypeId] = form.draft.field("payloadDataTypeId", event?.payloadDataTypeId ?? "");

  useAssistantField({ id: "event.name", label: t("assistant.name"), group: t("assistant.group"), value: name, onChange: setName });
  useAssistantField({
    id: "event.description",
    label: t("assistant.description"),
    group: t("assistant.group"),
    description: t("assistant.descriptionHint"),
    value: description,
    onChange: setDescription,
    multiline: true,
  });
  useAssistantField({
    id: "event.payloadDataType",
    label: t("assistant.payload"),
    group: t("assistant.group"),
    description: t("assistant.payloadHint"),
    value: dataTypes.find((dataType) => dataType.id === payloadDataTypeId)?.name ?? "",
  });

  const save = async () => {
    const data = { name: name.trim(), description: description.trim() || undefined, payloadDataTypeId };
    // A PATCH keeps what it does not receive, so an emptied description is sent empty.
    if (event) await update.mutateAsync({ id: event.id, data: { ...data, description: description.trim() } });
    else await create.mutateAsync(data);
    return translate("event", isEdit ? "toast.saved" : "toast.created", { name: data.name });
  };
  const canSave = name.trim() !== "" && payloadDataTypeId !== "" && !form.isSubmitting;
  const title = isEdit ? t("title.edit") : t("title.new");

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content variant="entity" label={title}>
        <Modal.Header>
          <Modal.Heading eyebrow={isEdit ? t("eyebrow.edit") : t("eyebrow.new")}>{title}</Modal.Heading>
          <Modal.Close />
        </Modal.Header>

        <Modal.Body>
          <Textbox.Root label={t("name")} errorText={form.fieldErrors.name}>
            <Textbox.InputWrapper className="input-secondary" hasError={!!form.fieldErrors.name}>
              <Textbox.Input
                placeholder={t("namePlaceholder")}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={!!form.fieldErrors.name}
                autoFocus
              />
            </Textbox.InputWrapper>
            <Textbox.Counter limit={LIMITS.name} />
          </Textbox.Root>
          <Textbox.Root label={t("description")} isOptionalLabel errorText={form.fieldErrors.description}>
            <AssistantFieldButton fieldId="event.description" label={t("assistant.button")} />
            <Textbox.TextArea
              rows={5}
              className="input-secondary"
              placeholder={t("descriptionPlaceholder")}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <Textbox.Counter limit={LIMITS.description} />
          </Textbox.Root>
          <Select.Root label={t("payload")}>
            <Select.Input
              ariaLabel={t("payload")}
              options={dataTypes.map((dataType) => ({ label: dataType.name, value: dataType.id }))}
              value={payloadDataTypeId}
              onValueChange={setPayloadDataTypeId}
            />
          </Select.Root>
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
