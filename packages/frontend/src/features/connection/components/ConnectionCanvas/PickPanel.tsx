"use client";

import { IntoFlow, seedOfEdges } from "@/features/flow";
import { EndMark, EndName, KindMark } from "@/features/graph/components/KindMark";
import Panel from "@/features/graph/components/Panel";
import type { Edge } from "@/features/graph/model";
import { useT } from "@/i18n";
import type { ProjectRef } from "@/utils/routes";
import EdgeChoice, { Choice } from "./EdgeChoice";
import styles from "./UnfinishedPanel.module.scss";
import type { FlowPick } from "./useFlowPick";

type Props = { projectId: string; projectRef: ProjectRef; edges: readonly Edge[]; pick: FlowPick };

/** The cards and connections chosen so far, and the flow they go into together. */
export default function PickPanel({ projectId, projectRef, edges, pick: { lines, nodes, ends, between, add, remove, toggleNode, stop } }: Props) {
  const t = useT("connection");
  const all = [...lines, ...between];
  const count = nodes.length + lines.length;
  const shownBy = nodes.length > 0 ? [] : lines[0]?.flows.map((flow) => flow.id).filter((id) => lines.every((edge) => edge.flows.some((flow) => flow.id === id)));
  const unflowed = edges.filter((edge) => edge.flows.length === 0 && !all.includes(edge));
  return (
    <Panel
      title={t("choose.title", { count })}
      label={t("choose.label")}
      closeLabel={t("choose.stop")}
      onClose={stop}
      foot={
        // A flow about one service is called like it.
        <IntoFlow projectId={projectId} projectRef={projectRef} seed={seedOfEdges(all, ends)} about={count === 1 && nodes[0] && !nodes[0].element ? nodes[0].name : undefined} disabled={count === 0} except={shownBy} onDone={stop}>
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
      {nodes.length > 0 && (
        <section>
          <h3>{t("choose.cards")}</h3>
          <div className={styles.group}>
            {nodes.map(({ id, name, element, ends: own }) => (
              <Choice key={id} checked onChange={() => toggleNode(id)}>
                <span>
                  {element ? <EndMark end={element} size={13} /> : <KindMark type={own[0]?.type === "externalTool" ? "externalTool" : "service"} size={13} />}
                  {element ? <EndName end={element} /> : <strong>{name}</strong>}
                </span>
              </Choice>
            ))}
          </div>
          {between.length > 0 && <p className={styles.hint}>{t("choose.between", { count: between.length })}</p>}
          {nodes.length > 1 && <p className={styles.hint}>{t("choose.connect")}</p>}
        </section>
      )}
      {lines.length > 0 && (
        <section>
          <h3>{t("choose.lines")}</h3>
          <div className={styles.group}>
            {lines.map((edge) => (
              <EdgeChoice key={edge.key} edge={edge} checked onChange={() => remove(edge)} />
            ))}
          </div>
        </section>
      )}
    </Panel>
  );
}
