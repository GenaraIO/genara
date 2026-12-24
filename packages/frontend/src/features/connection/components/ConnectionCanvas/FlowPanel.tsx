"use client";

import Link from "next/link";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import type { FlowSummary } from "../../graph/model";
import Panel from "./Panel";
import styles from "./ConnectionCanvas.module.scss";

type Props = {
  projectRef: ProjectRef;
  flows: FlowSummary[];
  chosen?: string;
  /** What is open; without it, the whole graph is. */
  name?: string;
  onChoose: (flowId?: string) => void;
  onClose: () => void;
};

/** The flows that draw something of the picture; the chosen one is lit in it, also one step deeper. */
export default function FlowPanel({ projectRef, flows, chosen, name, onChoose, onClose }: Props) {
  const t = useT("connection");
  return (
    <Panel title={t("flows.title")} label={t("flows.title")} closeLabel={t("flows.close")} onClose={onClose}>
      <p className={styles.hint}>{flows.length === 0 ? t("flows.none") : name ? t("flows.hintIn", { name }) : t("flows.hint")}</p>
      <section>
        {flows.map((flow) => {
          const on = flow.id === chosen;
          return (
            <div key={flow.id} className={`${styles.flow} ${on ? styles.flowChosen : ""}`}>
              <button type="button" aria-pressed={on} onClick={() => onChoose(on ? undefined : flow.id)}>
                {flow.name}
                <span>{t("flows.connections", { count: flow.connections })}</span>
              </button>
              {on && <Link href={ROUTES.projectFlow(projectRef, flow.id)}>{t("flows.open")}</Link>}
            </div>
          );
        })}
      </section>
      {chosen && (
        <button type="button" className={styles.clear} onClick={() => onChoose()}>
          {t("flows.clear")}
        </button>
      )}
    </Panel>
  );
}
