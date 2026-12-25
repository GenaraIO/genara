"use client";

import { Modal, Select, Textbox } from "@/components/ui";
import { useEntityForm } from "@/features/drafts";
import { useServices } from "@/features/service";
import { translate, useT } from "@/i18n";
import type { WorkloadResponse } from "@core/schemas/connection";
import { useWorkloadMutations } from "../hooks";
import DeleteWorkloadDialog from "./DeleteWorkloadDialog";

type Props = { projectId: string; workload?: WorkloadResponse; workloads: WorkloadResponse[]; onClose: () => void };

/** A workload runs services together in one app; a service is in one workload at most. */
export default function WorkloadModal({ projectId, workload, workloads, onClose }: Props) {
  const t = useT("workload");
  const isEdit = Boolean(workload);
  const { data: services = [] } = useServices(projectId);
  const { create, update } = useWorkloadMutations(projectId);
  const form = useEntityForm({ draftKey: `workload:${projectId}:${workload?.id ?? "new"}`, onClose, failureCode: "ERR_CLIENT_WORKLOAD_SAVE_FAILED" });
  const [name, setName] = form.draft.field("name", workload?.name ?? "");
  const [description, setDescription] = form.draft.field("description", workload?.description ?? "");
  const [serviceIds, setServiceIds] = form.draft.field<string[]>("serviceIds", workload?.serviceIds ?? []);
  // A service already in another workload is offered with that workload's name and refused by the server.
  const takenBy = new Map(workloads.filter((each) => each.id !== workload?.id).flatMap((each) => each.serviceIds.map((id) => [id, each.name] as const)));

  const save = async () => {
    const data = { name: name.trim(), serviceIds };
    if (workload) await update.mutateAsync({ id: workload.id, data: { ...data, description: description.trim() || null } });
    else await create.mutateAsync({ ...data, ...(description.trim() ? { description: description.trim() } : {}) });
    return translate("workload", isEdit ? "toast.saved" : "toast.created", { name: data.name });
  };
  const title = t(isEdit ? "modal.editTitle" : "modal.newTitle");

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content variant="entity" label={title}>
        <Modal.Header>
          <Modal.Heading eyebrow={t("modal.eyebrow")}>{title}</Modal.Heading>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body>
          <Textbox.Root label={t("modal.name")} errorText={form.fieldErrors.name}>
            <Textbox.InputWrapper className="input-secondary" hasError={!!form.fieldErrors.name}>
              <Textbox.Input placeholder={t("modal.namePlaceholder")} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
            </Textbox.InputWrapper>
            <Textbox.Helper>{t("modal.nameHelper")}</Textbox.Helper>
          </Textbox.Root>
          <Select.Root label={t("modal.services")}>
            <Select.Input
              ariaLabel={t("modal.services")}
              placeholder={t("modal.servicesPlaceholder")}
              values={serviceIds}
              onValuesChange={setServiceIds}
              options={services.map((service) => ({
                value: service.id,
                label: takenBy.has(service.id) ? t("modal.taken", { service: service.name, workload: takenBy.get(service.id)! }) : service.name,
              }))}>
              <Select.Search placeholder={t("modal.searchServices")} />
              <Select.Options />
            </Select.Input>
          </Select.Root>
          <Textbox.Root label={t("modal.description")} isOptionalLabel>
            <Textbox.TextArea rows={3} className="input-secondary" value={description} onChange={(e) => setDescription(e.target.value)} />
          </Textbox.Root>
        </Modal.Body>
        <Modal.Footer>
          {workload && (
            <Modal.Delete disabled={form.isSubmitting}>
              {(close) => <DeleteWorkloadDialog projectId={projectId} workload={workload} onClose={close} onDeleted={form.close} />}
            </Modal.Delete>
          )}
          <Modal.Actions>
            <button className="secondary-button medium-button" onClick={form.close}>
              {t("cancel")}
            </button>
            <button className="cta-button medium-button" onClick={() => form.submit(save)} disabled={!name.trim() || serviceIds.length === 0 || form.isSubmitting}>
              {form.isSubmitting ? t("saving") : t(isEdit ? "modal.save" : "modal.create")}
            </button>
          </Modal.Actions>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
