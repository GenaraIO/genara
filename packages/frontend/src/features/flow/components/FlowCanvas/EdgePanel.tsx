"use client";

import Link from "next/link";
import { Trash2 } from "lucide-react";
import canvas from "@/features/connection/components/ConnectionCanvas/ConnectionCanvas.module.scss";
import Panel from "@/features/connection/components/ConnectionCanvas/Panel";
import { EndName, kindClass, KindMark } from "@/features/connection/components/KindMark";
import type { End } from "@/features/connection/graph/model";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import type { FlowEdgeData } from "../../canvas";
import styles from "./FlowCanvas.module.scss";

type Props = { projectRef: ProjectRef; flowId: string; from: End; to: End; data: FlowEdgeData; onRemove: () => void; onClose: () => void };

/** The connection the chosen line stands for, and the other flows that draw it. Removing the line takes it out of this flow only. */
export default function EdgePanel({ projectRef, flowId, from, to, data: { kind, connection, access }, onRemove, onClose }: Props) {
  const t = useT("flow");
  const tConnection = useT("connection");
  const others = connection?.flows.filter((flow) => flow.id !== flowId) ?? [];
  return (
    <Panel title={tConnection("map.pair", { a: from.label || t("element"), b: to.label || t("element") })} label={t("inspector.label")} closeLabel={t("close")} onClose={onClose}>
      <section>
        <h3>{t("inspector.label")}</h3>
        <div className={canvas.call}>
          {[from, to].map((end) => (
            <Link key={end.key} href={ROUTES.projectConnectionNode(projectRef, end.key, flowId)} className={canvas.end}>
              <KindMark type={end.type} size={13} />
              <EndName end={end} whole />
            </Link>
          ))}
          <span className={canvas.facts}>
            <span className={`${canvas.kind} ${kindClass(kind)}`}>{access ? t(`access.${access}`) : tConnection(`link.${kind}`)}</span>
            {!connection && <span className={canvas.warning}>{t("inspector.new")}</span>}
          </span>
        </div>
        <p className={styles.panelHint}>{t("inspector.hint")}</p>
      </section>
      {others.length > 0 && (
        <section>
          <h3>{t("inspector.others")}</h3>
          {others.map((flow) => (
            <Link key={flow.id} href={ROUTES.projectFlow(projectRef, flow.name)} className={`${canvas.call} ${styles.otherFlow}`}>
              {flow.name}
            </Link>
          ))}
        </section>
      )}
      <section>
        <button type="button" className={styles.removeEdge} onClick={onRemove}>
          <Trash2 size={13} aria-hidden /> {t("menu.deleteEdge")}
        </button>
      </section>
    </Panel>
  );
}
