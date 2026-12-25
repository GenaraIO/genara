"use client";

import Link from "next/link";
import { Route } from "lucide-react";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { collectFlows, flowsOf, isInFlow, isUnflowed, type Link as GraphLink } from "@/features/graph/model";
import { kindClass } from "@/features/graph/components/KindMark";
import styles from "@/features/graph/components/canvas.module.scss";
import Panel from "@/features/graph/components/Panel";
import PanelEnd from "@/features/graph/components/PanelEnd";

type Props = {
  projectRef: ProjectRef;
  title: string;
  /** What talks over the line, by direction. */
  directions: { label: string; links: GraphLink[] }[];
  flowId?: string;
  onFlow: (flowId?: string) => void;
  /** Starts choosing what goes into a flow, with this line. */
  onChoose: () => void;
  onClose: () => void;
};

/** What is behind one line: the flows that show why it is there, and which element calls which, and how. Each leads to its own page. */
export default function LinePanel({ projectRef, title, directions, flowId, onFlow, onChoose, onClose }: Props) {
  const t = useT("connection");
  const flows = collectFlows(directions.flatMap((direction) => direction.links));
  const flow = flows.find((entry) => entry.id === flowId);
  const edges = [...new Map(directions.flatMap(({ links }) => links.flatMap((link) => link.edges)).map((edge) => [edge.id, edge])).values()];
  const missing = edges.filter((edge) => edge.flows.length === 0);
  return (
    <Panel
      title={title}
      label={t("pair.label")}
      closeLabel={t("pair.close")}
      onClose={onClose}
      foot={
        <button type="button" className={`${missing.length > 0 ? "cta-button" : "secondary-button"} small-button`} title={t("choose.key")} onClick={onChoose}>
          <Route size={14} aria-hidden /> {t("choose.start")}
        </button>
      }>
      <section>
        <h3>{t("flows.title")}</h3>
        {flows.length === 0 && <p className={styles.warning}>{t("flows.none")}</p>}
        {flows.map((entry) => (
          <div key={entry.id} className={`${styles.flow} ${entry.id === flowId ? styles.flowChosen : ""}`}>
            <button type="button" aria-pressed={entry.id === flowId} title={t("flows.light")} onClick={() => onFlow(entry.id === flowId ? undefined : entry.id)}>
              {entry.name}
            </button>
            <Link href={ROUTES.projectFlow(projectRef, entry.id)}>{t("flows.open")}</Link>
          </div>
        ))}
        {missing.length > 0 && flows.length > 0 && <p className={styles.warning}>{t("flows.missing", { count: missing.length })}</p>}
      </section>
      {directions.map(({ label, links }) => (
        <section key={label}>
          <h3>{label}</h3>
          {links.map((link) => {
            const names = flowsOf(link).map((entry) => entry.name).join(", ");
            const unflowed = isUnflowed(link.edges);
            const levels = link.edges.flatMap((edge) => (edge.access ? [edge.access] : []));
            return (
              <div key={link.edges.map((edge) => edge.id).join(" ")} className={`${styles.call} ${flow && !isInFlow(link, flow.id) ? styles.aside : ""}`}>
                {[link.from, ...(link.via ? [link.via] : []), link.to].map((end, i) => (
                  <PanelEnd key={i} end={end} projectRef={projectRef} flowId={flow?.id} />
                ))}
                <span className={styles.facts}>
                  <span className={`${styles.kind} ${kindClass(link.kind)}`}>{levels.length > 0 ? t(levels.includes("readwrite") ? "level.readwrite" : "level.read") : t(`link.${link.kind}`)}</span>
                  <span className={`${styles.names} ${unflowed ? styles.warning : ""}`} title={names}>
                    {unflowed ? t("list.unflowed") : names}
                  </span>
                </span>
              </div>
            );
          })}
        </section>
      ))}
    </Panel>
  );
}
