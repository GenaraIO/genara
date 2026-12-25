"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Modal, Select, Textbox } from "@/components/ui";
import { useEntityForm } from "@/features/drafts";
import { useDataTypes } from "@/features/data-type";
import { ServiceModal, useServices } from "@/features/service";
import { translate, useT } from "@/i18n";
import { createFunctionSchema } from "@core/schemas/function";
import { fieldLimits } from "@/utils/validation";
import { useFunctionMutations } from "../../hooks";
import type { FunctionResponse } from "../../types";
import DeleteFunctionDialog from "../DeleteFunctionDialog/DeleteFunctionDialog";

const LIMITS = fieldLimits(createFunctionSchema.shape);
// The select's value for "no type": a function may take or return nothing.
const NONE = "";

interface Props {
  projectId: string;
  serviceId?: string;
  fn?: FunctionResponse;
  onClose: () => void;
  onCreated?: (fn: FunctionResponse) => void;
}

export default function FunctionModal({ projectId, serviceId, fn, onClose, onCreated }: Props) {
  const t = useT("function");
  const isEdit = Boolean(fn);
  const { data: services = [] } = useServices(projectId);
  const { data: dataTypes = [] } = useDataTypes(projectId);
  const { create, update } = useFunctionMutations(projectId);
  const form = useEntityForm({
    draftKey: `function:${projectId}:${serviceId ?? "any"}:${fn?.id ?? "new"}`,
    onClose,
    failureCode: isEdit ? "ERR_CLIENT_FUNCTION_UPDATE_FAILED" : "ERR_CLIENT_FUNCTION_CREATE_FAILED",
  });
  const [pickedService, setPickedService] = form.draft.field("serviceId", fn?.serviceId ?? serviceId ?? "");
  const [name, setName] = form.draft.field("name", fn?.name ?? "");
  const [description, setDescription] = form.draft.field("description", fn?.description ?? "");
  const [input, setInput] = form.draft.field("input", fn?.inputDataTypeId ?? NONE);
  const [output, setOutput] = form.draft.field("output", fn?.outputDataTypeId ?? NONE);
  const [newService, setNewService] = useState(false);
  const owner = serviceId ?? pickedService;

  const typeOptions = [
    { value: NONE, label: t("type.none") },
    ...[...dataTypes].sort((a, b) => a.name.localeCompare(b.name)).map((dataType) => ({ value: dataType.id, label: dataType.name })),
  ];

  const save = async () => {
    const base = { name: name.trim(), description: description.trim() };
    if (fn) {
      // null clears a type: a PATCH keeps what it does not receive.
      const data = { ...base, serviceId: owner, inputDataTypeId: input || null, outputDataTypeId: output || null };
      await update.mutateAsync({ id: fn.id, data });
    } else {
      const created = await create.mutateAsync({ ...base, serviceId: owner, ...(input ? { inputDataTypeId: input } : {}), ...(output ? { outputDataTypeId: output } : {}) });
      onCreated?.(created);
    }
    return translate("function", isEdit ? "toast.saved" : "toast.created", { name: base.name });
  };
  const canSave = name.trim() !== "" && Boolean(owner) && !form.isSubmitting;
  const title = isEdit ? t("title.edit") : t("title.new");

  const typeSelect = (label: string, helper: string, value: string, onChange: (value: string) => void) => (
    <div>
      <Select.Root label={label}>
        <Select.Input ariaLabel={label} value={value} onValueChange={onChange} options={typeOptions}>
          <Select.Search placeholder={t("type.search")} />
          <Select.Options emptyText={t("service.noMatch")} />
        </Select.Input>
      </Select.Root>
      <Textbox.Helper>{helper}</Textbox.Helper>
    </div>
  );

  return (
    <>
      <Modal open onOpenChange={(open) => !open && onClose()}>
        <Modal.Content variant="entity" label={title}>
          <Modal.Header>
            <Modal.Heading eyebrow={isEdit ? t("eyebrow.edit") : t("eyebrow.new")}>{title}</Modal.Heading>
            <Modal.Close />
          </Modal.Header>

          <Modal.Body>
            {!serviceId && (
              <div>
                <Select.Root label={t("service")}>
                  <Select.Input
                    value={pickedService}
                    onValueChange={setPickedService}
                    placeholder={t("service.select")}
                    options={services.map((service) => ({ value: service.id, label: service.name }))}>
                    <Select.Search placeholder={t("service.search")} />
                    <Select.Options emptyText={services.length === 0 ? t("service.none") : t("service.noMatch")} />
                    <Select.Footer icon={<Plus size={13} />} onSelect={() => setNewService(true)}>
                      {t("service.new")}
                    </Select.Footer>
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
              <Textbox.TextArea
                rows={4}
                className="input-secondary"
                placeholder={t("descriptionPlaceholder")}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              <Textbox.Counter limit={LIMITS.description} />
            </Textbox.Root>
            {typeSelect(t("input"), t("input.helper"), input, setInput)}
            {typeSelect(t("output"), t("output.helper"), output, setOutput)}
          </Modal.Body>

          <Modal.Footer>
            {fn && (
              <Modal.Delete disabled={form.isSubmitting}>
                {(close) => <DeleteFunctionDialog projectId={projectId} fn={fn} onClose={close} onDeleted={form.close} />}
              </Modal.Delete>
            )}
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
      {newService && <ServiceModal projectId={projectId} onCreated={(service) => setPickedService(service.id)} onClose={() => setNewService(false)} />}
    </>
  );
}
