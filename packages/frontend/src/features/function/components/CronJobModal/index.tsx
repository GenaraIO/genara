"use client";

import { isCronSchedule } from "@genara-io/model";
import { Modal, Select, Textbox } from "@/components/ui";
import { useEntityForm } from "@/features/drafts";
import { translate, useT } from "@/i18n";
import { createCronJobSchema } from "@core/schemas/cron-job";
import { fieldLimits } from "@/utils/validation";
import { useCronJobMutations } from "../../hooks";
import type { CronJobResponse } from "../../types";
import DeleteCronJobDialog from "../DeleteCronJobDialog/DeleteCronJobDialog";

const LIMITS = fieldLimits(createCronJobSchema.shape);
const TIME_ZONES = ["UTC", ...Intl.supportedValuesOf("timeZone").filter((zone) => zone !== "UTC")];

interface Props {
  projectId: string;
  cronJob?: CronJobResponse;
  onClose: () => void;
  onCreated?: (cronJob: CronJobResponse) => void;
}

export default function CronJobModal({ projectId, cronJob, onClose, onCreated }: Props) {
  const t = useT("function");
  const isEdit = Boolean(cronJob);
  const { create, update } = useCronJobMutations(projectId);
  const form = useEntityForm({
    draftKey: `job:${projectId}:${cronJob?.id ?? "new"}`,
    onClose,
    failureCode: isEdit ? "ERR_CLIENT_CRON_JOB_UPDATE_FAILED" : "ERR_CLIENT_CRON_JOB_CREATE_FAILED",
  });
  const [name, setName] = form.draft.field("name", cronJob?.name ?? "");
  const [description, setDescription] = form.draft.field("description", cronJob?.description ?? "");
  const [schedule, setSchedule] = form.draft.field("schedule", cronJob?.schedule ?? "0 3 * * *");
  const [timezone, setTimezone] = form.draft.field("timezone", cronJob?.timezone ?? "UTC");
  const scheduleValid = isCronSchedule(schedule);
  const scheduleError = form.fieldErrors.schedule ?? (scheduleValid ? undefined : t("cronJob.scheduleInvalid"));

  const save = async () => {
    const data = { name: name.trim(), description: description.trim(), schedule: schedule.trim(), timezone };
    if (cronJob) {
      await update.mutateAsync({ id: cronJob.id, data });
    } else {
      const created = await create.mutateAsync(data);
      onCreated?.(created);
    }
    return translate("function", isEdit ? "cronJob.toast.saved" : "cronJob.toast.created", { name: data.name });
  };
  const canSave = name.trim() !== "" && scheduleValid && !form.isSubmitting;
  const title = isEdit ? t("cronJob.title.edit") : t("cronJob.title.new");

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content variant="entity" label={title}>
        <Modal.Header>
          <Modal.Heading eyebrow={isEdit ? t("cronJob.eyebrow.edit") : t("cronJob.eyebrow.new")}>{title}</Modal.Heading>
          <Modal.Close />
        </Modal.Header>

        <Modal.Body>
          <Textbox.Helper>{t("cronJob.helper")}</Textbox.Helper>
          <Textbox.Root label={t("cronJob.name")} errorText={form.fieldErrors.name}>
            <Textbox.InputWrapper className="input-secondary" hasError={!!form.fieldErrors.name}>
              <Textbox.Input
                placeholder={t("cronJob.namePlaceholder")}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={!!form.fieldErrors.name}
                autoFocus
              />
            </Textbox.InputWrapper>
            <Textbox.Counter limit={LIMITS.name} />
          </Textbox.Root>
          <Textbox.Root label={t("cronJob.description")} isOptionalLabel errorText={form.fieldErrors.description}>
            <Textbox.TextArea
              rows={3}
              className="input-secondary"
              placeholder={t("cronJob.descriptionPlaceholder")}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <Textbox.Counter limit={LIMITS.description} />
          </Textbox.Root>
          <Textbox.Root label={t("cronJob.schedule")} errorText={scheduleError}>
            <Textbox.InputWrapper className="input-secondary" hasError={!!scheduleError}>
              <Textbox.Input
                placeholder={t("cronJob.schedulePlaceholder")}
                value={schedule}
                onChange={(e) => setSchedule(e.target.value)}
                aria-invalid={!!scheduleError}
              />
            </Textbox.InputWrapper>
          </Textbox.Root>
          <Select.Root label={t("cronJob.timezone")}>
            <Select.Input
              ariaLabel={t("cronJob.timezone")}
              options={TIME_ZONES.map((zone) => ({ value: zone, label: zone }))}
              value={timezone}
              onValueChange={setTimezone}
            />
          </Select.Root>
        </Modal.Body>

        <Modal.Footer>
          {cronJob && (
            <Modal.Delete disabled={form.isSubmitting}>
              {(close) => <DeleteCronJobDialog projectId={projectId} cronJob={cronJob} onClose={close} onDeleted={form.close} />}
            </Modal.Delete>
          )}
          <Modal.Actions>
            <button className="secondary-button medium-button" onClick={form.close}>
              {t("cancel")}
            </button>
            <button className="cta-button medium-button" onClick={() => form.submit(save)} disabled={!canSave}>
              {form.isSubmitting ? (isEdit ? t("saving") : t("creating")) : isEdit ? t("saveChanges") : t("cronJob.create")}
            </button>
          </Modal.Actions>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
