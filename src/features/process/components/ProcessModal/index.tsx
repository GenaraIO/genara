"use client";

import { Modal, Select, Textbox } from "@/components/ui";
import { AssistantFieldButton, useAssistantField } from "@/features/assistant";
import { useEntityForm } from "@/features/drafts";
import { useServices } from "@/features/service";
import { translate, useT } from "@/i18n";
import { createProcessSchema } from "@/schemas/process";
import { fieldLimits } from "@/utils/validation";
import { useProcessMutations } from "../../hooks";
import { ownerFromKey, ownerKey, ownerOf, type ProcessResponse } from "../../types";

const LIMITS = fieldLimits(createProcessSchema.shape);

interface Props {
  projectId: string;
  serviceId?: string;
  process?: ProcessResponse;
  onClose: () => void;
}

export default function ProcessModal({ projectId, serviceId, process, onClose }: Props) {
  const t = useT("process");
  const isEdit = Boolean(process);
  const canPickService = !serviceId && !process;
  const savedOwner = process ? ownerOf(process) : undefined;
  const { data: services = [] } = useServices(projectId, { enabled: canPickService });
  const { create, update } = useProcessMutations(projectId);
  const form = useEntityForm({
    draftKey: `process:${projectId}:${serviceId ?? "any"}:${process?.id ?? "new"}`,
    onClose,
    failureCode: isEdit ? "ERR_CLIENT_PROCESS_UPDATE_FAILED" : "ERR_CLIENT_PROCESS_CREATE_FAILED",
  });
  const [pickedOwner, setPickedOwner] = form.draft.field("owner", "");
  const [name, setName] = form.draft.field("name", process?.name ?? "");
  const [description, setDescription] = form.draft.field("description", process?.description ?? "");
  const owner = serviceId ? { serviceId } : savedOwner ?? ownerFromKey(pickedOwner);

  useAssistantField({ id: "process.name", label: t("assistant.name"), group: t("assistant.group"), value: name, onChange: setName });
  useAssistantField({
    id: "process.description",
    label: t("assistant.description"),
    group: t("assistant.group"),
    description: t("assistant.descriptionHint"),
    value: description,
    onChange: setDescription,
    multiline: true,
  });

  const save = async () => {
    const data = { name: name.trim(), description: description.trim() };
    if (process && owner) await update.mutateAsync({ owner, id: process.id, data });
    else if (owner) await create.mutateAsync({ owner, data });
    return translate("process", isEdit ? "toast.saved" : "toast.created", { name: data.name });
  };
  const canSave = name.trim() !== "" && Boolean(owner) && !form.isSubmitting;
  const title = isEdit ? t("title.edit") : t("title.new");

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content variant="entity" label={title}>
        <Modal.Header>
          <Modal.Heading eyebrow={isEdit ? t("eyebrow.edit") : t("eyebrow.new")}>{title}</Modal.Heading>
          <Modal.Close />
        </Modal.Header>

        <Modal.Body>
          {canPickService && (
            <div>
              <Select.Root label={t("service")}>
                <Select.Input
                  value={pickedOwner}
                  onValueChange={setPickedOwner}
                  placeholder={t("service.select")}
                  options={services.map((service) => ({ value: ownerKey({ serviceId: service.id }), label: service.name }))}>
                  <Select.Search placeholder={t("service.search")} />
                  <Select.Options emptyText={services.length === 0 ? t("service.none") : t("service.noMatch")} />
                </Select.Input>
              </Select.Root>
              <Textbox.Helper>{t("service.helper")}</Textbox.Helper>
            </div>
          )}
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
            <AssistantFieldButton fieldId="process.description" label={t("assistant.button")} />
            <Textbox.TextArea
              rows={5}
              className="input-secondary"
              placeholder={t("descriptionPlaceholder")}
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
