"use client";

import { useFlowPalette } from "@/features/graph/hooks";
import { Modal, Select, Textbox } from "@/components/ui";
import { useEntityForm } from "@/features/drafts";
import { useFlows } from "@/features/flow/hooks";
import { translate, useT } from "@/i18n";
import type { ElementTypeName } from "@core/schemas/flow";
import { useConnectionMutations } from "../hooks";
import { orientPair } from "@/features/graph/pairs";
import RefPicker, { type PickedRef } from "./RefPicker";

const NO_FLOW = "";

type Props = {
  projectId: string;
  /** One end given by the page it opens from: an element's access tab fixes that element. */
  fixed?: { side: "from" | "to"; ref: PickedRef };
  onClose: () => void;
};

const blank = (type: ElementTypeName): PickedRef => ({ type, id: "" });

/** Creates a connection, or finds the one there is; a one-way pair given backwards is turned. */
export default function NewConnectionDialog({ projectId, fixed, onClose }: Props) {
  const t = useT("connection");
  const { data: palette } = useFlowPalette(projectId);
  const { data: flows = [] } = useFlows(projectId);
  const { create } = useConnectionMutations(projectId);
  const form = useEntityForm({ draftKey: `connection:${projectId}:${fixed?.ref.id ?? "new"}`, onClose, failureCode: "ERR_CLIENT_CONNECTION_SAVE_FAILED" });
  const [from, setFrom] = form.draft.field<PickedRef>("from", fixed?.side === "from" ? fixed.ref : blank("actor"));
  const [to, setTo] = form.draft.field<PickedRef>("to", fixed?.side === "to" ? fixed.ref : blank("endpoint"));
  const [access, setAccess] = form.draft.field<"read" | "readwrite">("access", "readwrite");
  const [flowId, setFlowId] = form.draft.field("flowId", NO_FLOW);

  const complete = from.id !== "" && to.id !== "";
  const pair = complete ? orientPair(from, to) : undefined;
  const turned = pair !== undefined && pair.from !== from;
  const intoDatabase = pair?.to.type === "database";

  const save = async () => {
    if (!pair) return;
    const { created } = await create.mutateAsync({
      from: pair.from,
      to: pair.to,
      ...(intoDatabase ? { access } : {}),
      ...(flowId ? { flowId } : {}),
    });
    return translate("connection", created ? "toast.created" : "toast.exists");
  };

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content variant="entity" label={t("new.title")}>
        <Modal.Header>
          <Modal.Heading eyebrow={t("new.eyebrow")}>{t("new.title")}</Modal.Heading>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body>
          {palette ? (
            <>
              {fixed?.side === "from" ? null : <RefPicker label={t("new.from")} palette={palette} value={from} onChange={setFrom} />}
              {fixed?.side === "to" ? null : <RefPicker label={t("new.to")} palette={palette} value={to} onChange={setTo} />}
            </>
          ) : (
            <Textbox.Helper>{t("loading")}</Textbox.Helper>
          )}
          {complete && !pair ? <Textbox.Error>{t("new.notAllowed", { from: t(`kind.${from.type}`), to: t(`kind.${to.type}`) })}</Textbox.Error> : null}
          {turned ? <Textbox.Helper>{t("new.turned")}</Textbox.Helper> : null}
          {intoDatabase ? (
            <Select.Root label={t("new.access")}>
              <Select.Input
                ariaLabel={t("new.access")}
                value={access}
                onValueChange={(value) => setAccess(value === "read" ? "read" : "readwrite")}
                options={[
                  { value: "readwrite", label: t("access.readwrite") },
                  { value: "read", label: t("access.read") },
                ]}
              />
            </Select.Root>
          ) : null}
          <div>
            <Select.Root label={t("new.flow")}>
              <Select.Input
                ariaLabel={t("new.flow")}
                value={flowId}
                onValueChange={setFlowId}
                options={[{ value: NO_FLOW, label: t("new.noFlow") }, ...flows.map((flow) => ({ value: flow.id, label: flow.name }))]}
              />
            </Select.Root>
            <Textbox.Helper>{t("new.flowHelper")}</Textbox.Helper>
          </div>
        </Modal.Body>
        <Modal.Footer>
          <Modal.Actions>
            <button className="secondary-button medium-button" onClick={form.close}>
              {t("cancel")}
            </button>
            <button className="cta-button medium-button" onClick={() => form.submit(save)} disabled={!pair || form.isSubmitting}>
              {form.isSubmitting ? t("saving") : t("new.submit")}
            </button>
          </Modal.Actions>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
