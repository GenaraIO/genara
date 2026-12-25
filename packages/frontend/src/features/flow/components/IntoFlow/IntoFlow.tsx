"use client";

import type { ReactNode } from "react";
import { Route } from "lucide-react";
import { Select } from "@/components/ui";
import { useT } from "@/i18n";
import type { ProjectRef } from "@/utils/routes";
import { useFlows } from "../../hooks";
import type { FlowSeed } from "../../seed";
import { useFlowDrafts } from "../../useFlowDrafts";
import styles from "./IntoFlow.module.scss";

type Props = {
  projectId: string;
  projectRef: ProjectRef;
  seed: FlowSeed;
  /** The service or workload it is about: the name of a new flow. */
  about?: string;
  disabled?: boolean;
  /** Flows that show it already are not offered. */
  except?: readonly string[];
  /** They are on their way. */
  onDone?: () => void;
  /** Beside the button. */
  children?: ReactNode;
};

/** Brings connections and their elements onto a flow: a new one, a draft, or one that is saved. It opens there and is saved there. */
export default function IntoFlow({ projectId, projectRef, seed, about, disabled, except = [], onDone, children }: Props) {
  const t = useT("flow");
  const { data: flows = [] } = useFlows(projectId);
  const { drafts, create, addToDraft, addToFlow } = useFlowDrafts(projectId, projectRef);
  const options = [
    ...drafts.map((draft) => ({ value: draft.id, label: draft.name ? t("into.draft", { name: draft.name }) : t("into.untitled") })),
    ...flows.filter((flow) => !except.includes(flow.id)).map((flow) => ({ value: flow.id, label: flow.name })),
  ];
  const add = (id: string) => {
    const flow = flows.find((entry) => entry.id === id);
    if (flow) addToFlow(flow, seed);
    else addToDraft(id, seed);
    onDone?.();
  };
  return (
    <div className={styles.into}>
      {options.length > 0 && !disabled && (
        <Select.Input ariaLabel={t("into.existing")} placeholder={t("into.existing")} value="" onValueChange={add} options={options}>
          <Select.Search placeholder={t("into.search")} />
          <Select.Options emptyText={t("into.none")} />
        </Select.Input>
      )}
      <div className={styles.confirm}>
        {children}
        <button
          type="button"
          className="cta-button small-button"
          disabled={disabled}
          onClick={() => {
            create(seed, about);
            onDone?.();
          }}>
          <Route size={14} aria-hidden /> {t("into.new")}
        </button>
      </div>
    </div>
  );
}
