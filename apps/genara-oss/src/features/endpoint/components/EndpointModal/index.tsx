"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Modal, Textbox } from "@/components/ui";
import { AssistantFieldButton, useAssistantField } from "@/features/assistant";
import { useT } from "@/i18n";
import { ParameterLocation } from "@genara-io/sdk-spec";
import styles from "./EndpointModal.module.scss";
import { DataTypeModal } from "@/features/data-type";
import { ServiceModal } from "@/features/service";
import ServiceRouteSection, { ServiceField } from "./ServiceRouteSection";
import RequestColumn from "./RequestColumn";
import ResponsesColumn from "./ResponsesColumn";
import { useEndpointForm } from "./useEndpointForm";
import DeleteEndpointDialog from "../DeleteEndpointDialog/DeleteEndpointDialog";
import EndpointLineagePanel from "./EndpointLineagePanel";
import type { EndpointResponse } from "../../types";
import { createEndpointSchema } from "@/schemas/endpoint";
import { fieldLimits } from "@/utils/validation";

// Neither field sits in a Textbox.Root, so each counter is handed its value directly.
const LIMITS = fieldLimits(createEndpointSchema.shape);

interface Props {
  projectId: string;
  endpoint?: EndpointResponse;
  initialServiceId?: string;
  onClose: () => void;
}

export default function EndpointModal({ projectId, endpoint, initialServiceId = "", onClose }: Props) {
  const t = useT("endpoint");
  const form = useEndpointForm({ projectId, endpoint, initialServiceId, onClose });
  const [confirmDelete, setConfirmDelete] = useState(false);

  useAssistantField({
    id: "endpoint.name",
    label: t("assistant.name"),
    group: t("assistant.group"),
    value: form.name,
    onChange: form.setName,
  });
  useAssistantField({
    id: "endpoint.description",
    label: t("assistant.description"),
    group: t("assistant.group"),
    description: t("assistant.descriptionHint"),
    value: form.description,
    onChange: form.setDescription,
    multiline: true,
  });


  const submitLabel = form.isSubmitting
    ? form.isEdit
      ? t("saving")
      : t("creating")
    : form.isEdit
      ? t("saveChanges")
      : t("create");

  const title = form.isEdit ? t("title.edit") : t("title.new");

  return (
    <>
      <Modal open onOpenChange={(open) => !open && onClose()}>
        <Modal.Content variant="entity" className={styles.modal} label={title}>
          <div className={styles.frame}>
            {confirmDelete && (
              <DeleteEndpointDialog
                projectId={projectId}
                endpoint={endpoint!}
                onClose={() => setConfirmDelete(false)}
                onDeleted={form.discard}
              />
            )}
            <Modal.Header>
              <Modal.Heading eyebrow={form.isEdit ? t("eyebrow.edit") : t("eyebrow.new")}>{title}</Modal.Heading>
              <Modal.Close />
            </Modal.Header>

            <fieldset className={styles.liveFieldset}>
              <div className={styles.detailsBlock}>
                <div className={styles.detailsFields}>
                  <div className={styles.titleField}>
                    <Textbox.Root label={t("name")} errorText={form.fieldErrors.name}>
                      <Textbox.InputWrapper className="input-secondary" hasError={!!form.fieldErrors.name}>
                        <Textbox.Input
                          id="endpoint-name"
                          value={form.name}
                          placeholder={t("namePlaceholder")}
                          aria-invalid={!!form.fieldErrors.name}
                          onChange={(event) => form.setName(event.target.value)}
                          autoFocus
                        />
                      </Textbox.InputWrapper>
                      <Textbox.Counter limit={LIMITS.name} />
                    </Textbox.Root>
                  </div>
                  <div className={styles.descriptionField}>
                    <Textbox.Root label={t("description")} isOptionalLabel>
                      <AssistantFieldButton fieldId="endpoint.description" label={t("assistant.button")} />
                      <Textbox.TextArea
                        rows={5}
                        id="endpoint-description"
                        className="input-secondary"
                        value={form.description}
                        placeholder={t("descriptionPlaceholder")}
                        onChange={(event) => form.setDescription(event.target.value)}
                      />
                      <Textbox.Counter limit={LIMITS.description} />
                    </Textbox.Root>
                  </div>
                </div>
                <div className={styles.sideColumn}>
                  <ServiceField
                    services={form.services}
                    serviceId={form.serviceId}
                    onServiceChange={form.setServiceId}
                    onCreateService={form.openCreateService}
                  />
                  {endpoint && (
                    <EndpointLineagePanel
                      projectId={projectId}
                      serviceId={endpoint.serviceId}
                      endpointId={endpoint.id}
                    />
                  )}
                </div>
              </div>

              <ServiceRouteSection
                method={form.method}
                onMethodChange={form.handleMethodChange}
                path={form.path}
                onPathChange={form.setPath}
                hint={form.parameterHint}
                gluedParams={form.gluedParams}
                fieldErrors={form.fieldErrors}
              />

              <div className={styles.split}>
                <RequestColumn
                  method={form.method}
                  dataTypes={form.dataTypes}
                  parameterDataTypeIds={form.parameterDataTypeIds}
                  pathParams={form.pathParams}
                  pathParamTypes={form.pathParamTypes}
                  fieldTypeOptions={form.fieldTypeOptions}
                  pathLinkedTypeName={form.pathLinkedTypeName}
                  onSelect={form.setParameterDataType}
                  onPathParamTypeChange={(paramName, type) =>
                    form.setPathParamTypes((prev) => ({ ...prev, [paramName]: type }))
                  }
                  onUnlinkPathType={() => form.setParameterDataType(ParameterLocation.Path, "")}
                  onCreatePathType={form.openCreateTypeFromPath}
                  onCreateType={form.openCreateTypeForParameter}
                />

                <ResponsesColumn
                  dataTypes={form.dataTypes}
                  fieldTypeOptions={form.fieldTypeOptions}
                  responseDataTypes={form.responseDataTypes}
                  takenStatusCodes={form.takenStatusCodes}
                  errors={form.responseErrors}
                  onAdd={form.addResponse}
                  onRemove={form.removeResponse}
                  onDataTypeChange={form.setResponseDataTypeId}
                  onCreateType={form.openCreateTypeForResponse}
                />
              </div>
            </fieldset>

            <Modal.Footer>
              {form.isEdit ? (
                <div className={styles.footerStart}>
                  <button
                    className="danger-outline-button medium-button"
                    onClick={() => setConfirmDelete(true)}
                    disabled={form.isSubmitting}>
                    <Trash2 size={14} />
                    {t("deleteEndpoint")}
                  </button>
                </div>
              ) : (
                <span className={styles.pathPreview}>
                  {form.path.trim() && `${form.method} ${form.path.trim()}`}
                </span>
              )}
              <Modal.Actions>
                <button className="secondary-button medium-button" onClick={form.discard}>
                  {t("cancel")}
                </button>
                <button
                  className="cta-button medium-button"
                  onClick={form.handleSubmit}
                  disabled={!form.canSubmit || form.isSubmitting}>
                  {submitLabel}
                </button>
              </Modal.Actions>
            </Modal.Footer>
          </div>
        </Modal.Content>
      </Modal>

      {form.dataTypeModal && (
        <DataTypeModal
          projectId={projectId}
          initialName={form.dataTypeModal.name}
          initialFields={form.dataTypeModal.fields}
          onCreated={(dt) => form.assignCreatedDataType(dt.id)}
          onClose={() => form.setDataTypeModal(null)}
        />
      )}

      {form.serviceModalOpen && (
        <ServiceModal
          projectId={projectId}
          onCreated={(service) => form.assignCreatedService(service.id)}
          onClose={() => form.setServiceModalOpen(false)}
        />
      )}
    </>
  );
}
