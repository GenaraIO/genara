"use client";

import Link from "next/link";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { collectFlows, flowsOf, isInFlow, isUnflowed, type Link as GraphLink } from "../../graph/model";
import { EndName, kindClass, KindMark } from "../KindMark";
import styles from "./ConnectionCanvas.module.scss";
import Panel from "./Panel";

type Props = {
  projectRef: ProjectRef;
  title: string;
  /** What talks over the line, by direction. */
  directions: { label: string; links: GraphLink[] }[];
  flowId?: string;
  onFlow: (flowId?: string) => void;
  onClose: () => void;
};

/** What is behind one line: the flows that show why it is there, and which element calls which, and how. Each leads to its own page. */
export default function LinePanel({ projectRef, title, directions, flowId, onFlow, onClose }: Props) {
  const t = useT("connection");
  const flows = collectFlows(directions.flatMap((direction) => direction.links));
  const flow = flows.find((entry) => entry.id === flowId);
  return (
    <Panel title={title} label={t("pair.label")} closeLabel={t("pair.close")} onClose={onClose}>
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
                  <Link key={i} href={ROUTES.projectConnectionNode(projectRef, end.key, flow?.id)} className={styles.end}>
                    <KindMark type={end.type} size={13} />
                    <EndName end={end} whole />
                  </Link>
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
