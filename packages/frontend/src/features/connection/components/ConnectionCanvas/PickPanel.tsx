"use client";

import { IntoFlow, seedOfEdges } from "@/features/flow";
import Panel from "@/features/graph/components/Panel";
import type { Edge } from "@/features/graph/model";
import { useT } from "@/i18n";
import type { ProjectRef } from "@/utils/routes";
import EdgeChoice from "./EdgeChoice";
import styles from "./UnfinishedPanel.module.scss";
import type { FlowPick } from "./useFlowPick";

type Props = { projectId: string; projectRef: ProjectRef; edges: readonly Edge[]; pick: FlowPick };

/** The connections chosen so far, and the flow they go into together. */
export default function PickPanel({ projectId, projectRef, edges, pick: { chosen, add, remove, stop } }: Props) {
  const t = useT("connection");
  const shownBy = chosen[0]?.flows.map((flow) => flow.id).filter((id) => chosen.every((edge) => edge.flows.some((flow) => flow.id === id)));
  const unflowed = edges.filter((edge) => edge.flows.length === 0 && !chosen.includes(edge));
  return (
    <Panel
      title={t("choose.title", { count: chosen.length })}
      label={t("choose.label")}
      closeLabel={t("choose.stop")}
      onClose={stop}
      foot={
        <IntoFlow projectId={projectId} projectRef={projectRef} seed={seedOfEdges(chosen)} disabled={chosen.length === 0} except={shownBy} onDone={stop}>
          <button type="button" className="secondary-button small-button" onClick={stop}>
            {t("choose.back")}
          </button>
        </IntoFlow>
      }>
      <section>
        <p className={styles.hint}>{t("choose.hint")}</p>
        {unflowed.length > 0 && (
          <button type="button" className="secondary-button small-button" onClick={() => add(unflowed.map((edge) => edge.key))}>
            {t("choose.unflowed", { count: unflowed.length })}
          </button>
        )}
      </section>
      {chosen.length > 0 && (
        <div className={styles.group}>
          {chosen.map((edge) => (
            <EdgeChoice key={edge.key} edge={edge} checked onChange={() => remove(edge)} />
          ))}
        </div>
      )}
    </Panel>
  );
}
