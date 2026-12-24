"use client";

import { useState } from "react";
import { Modal, ReferencesPanel, Select, Textbox } from "@/components/ui";
import { useFlowPalette, useFlows } from "@/features/flow/hooks";
import { useServices } from "@/features/service";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorCode, apiErrorMessage, apiErrorParams } from "@/utils/apiError";
import type { CanDeleteResult } from "@core/schemas/reference-check";
import { useConnectionMutations } from "../hooks";
import { BULK_CALLER_TYPES } from "../pairs";
import RefPicker, { type PickedRef } from "./RefPicker";

const NO_FLOW = "";

type Props = {
  projectId: string;
  mode: "grant" | "revoke";
  serviceId?: string;
  onClose: () => void;
};

/**
 * Grant everything connects a caller to every endpoint and function a service has now; one made later gets nothing.
 * Revoke everything takes those connections away, and out of the flows that draw them once that is confirmed.
 */
export default function BulkAccessDialog({ projectId, mode, serviceId: initialService, onClose }: Props) {
  const t = useT("connection");
  const { data: palette } = useFlowPalette(projectId);
  const { data: flows = [] } = useFlows(projectId);
  const { data: services = [] } = useServices(projectId);
  const { grant, revoke } = useConnectionMutations(projectId);
  const [caller, setCaller] = useState<PickedRef>({ type: "actor", id: "" });
  const [serviceId, setServiceId] = useState(initialService ?? "");
  const [flowId, setFlowId] = useState(NO_FLOW);
  // Flows still draw what a revoke would take: shown, and confirmed with the plan of that answer.
  const [blocked, setBlocked] = useState<{ references: CanDeleteResult["references"]; planHash?: string } | null>(null);
  const busy = grant.isPending || revoke.isPending;
  const serviceName = services.find((service) => service.id === serviceId)?.name ?? serviceId;

  const submit = async () => {
    const from = { type: caller.type, id: caller.id };
    try {
      if (mode === "grant") {
        const result = await grant.mutateAsync({ from, serviceId, ...(flowId ? { flowId } : {}) });
        toast.success(translate("connection", "bulk.granted", { created: result.created, existing: result.existing, service: serviceName }));
      } else {
        const result = await revoke.mutateAsync({ data: { from, serviceId }, ...(blocked?.planHash ? { plan: blocked.planHash } : {}) });
        toast.success(translate("connection", "bulk.revoked", { count: result.removed, service: serviceName }));
      }
      onClose();
    } catch (e) {
      const params = apiErrorParams(e);
      if (mode === "revoke" && apiErrorCode(e) === "ERR_CONNECTION_IN_FLOWS" && params && Array.isArray(params.references)) {
        setBlocked({ references: params.references as CanDeleteResult["references"], planHash: typeof params.planHash === "string" ? params.planHash : undefined });
        return;
      }
      toast.error(apiErrorMessage(e, "ERR_CLIENT_CONNECTION_SAVE_FAILED"));
    }
  };

  const title = t(mode === "grant" ? "bulk.grantTitle" : "bulk.revokeTitle");
  const canSubmit = caller.id !== "" && serviceId !== "" && !busy && (!blocked || Boolean(blocked.planHash));

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content variant="entity" label={title}>
        <Modal.Header>
          <Modal.Heading eyebrow={t("bulk.eyebrow")}>{title}</Modal.Heading>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body>
          <Textbox.Helper>{t(mode === "grant" ? "bulk.grantHelper" : "bulk.revokeHelper")}</Textbox.Helper>
          {palette ? (
            <RefPicker
              label={t("bulk.caller")}
              palette={palette}
              value={caller}
              kinds={BULK_CALLER_TYPES}
              onChange={(next) => {
                setCaller(next);
                setBlocked(null);
              }}
            />
          ) : null}
          <Select.Root label={t("bulk.service")}>
            <Select.Input
              ariaLabel={t("bulk.service")}
              value={serviceId}
              placeholder={t("picker.select")}
              onValueChange={(next) => {
                setServiceId(next);
                setBlocked(null);
              }}
              options={services.map((service) => ({ value: service.id, label: service.name }))}>
              <Select.Search placeholder={t("picker.search")} />
              <Select.Options emptyText={t("picker.noMatch")} />
            </Select.Input>
          </Select.Root>
          {mode === "grant" ? (
            <Select.Root label={t("new.flow")}>
              <Select.Input
                ariaLabel={t("new.flow")}
                value={flowId}
                onValueChange={setFlowId}
                options={[{ value: NO_FLOW, label: t("new.noFlow") }, ...flows.map((flow) => ({ value: flow.id, label: flow.name }))]}
              />
            </Select.Root>
          ) : null}
          {blocked ? (
            <>
              <Textbox.Error>{t("bulk.inFlows")}</Textbox.Error>
              <ReferencesPanel result={{ canDelete: false, references: blocked.references, planHash: blocked.planHash }} isLoading={false} />
            </>
          ) : null}
        </Modal.Body>
        <Modal.Footer>
          <Modal.Actions>
            <button className="secondary-button medium-button" onClick={onClose}>
              {t("cancel")}
            </button>
            <button className={`${mode === "revoke" ? "danger-button" : "cta-button"} medium-button`} onClick={submit} disabled={!canSubmit}>
              {busy ? t("saving") : blocked ? t("bulk.revokeAnyway") : t(mode === "grant" ? "bulk.grant" : "bulk.revoke")}
            </button>
          </Modal.Actions>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
