"use client";

import Link from "next/link";
import { EditButton, targetOf } from "@/features/element";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import type { End, ServiceNode } from "../../graph/model";
import { EndName, KindMark } from "../KindMark";
import styles from "./ConnectionCanvas.module.scss";

type Props = { projectRef: ProjectRef; flowId?: string } & ({ end: End; home?: string; service?: undefined } | { service: ServiceNode; end?: undefined; home?: undefined });

/** One element or service in a panel: it leads to its page in the graph, the pencil opens it here. */
export default function PanelEnd({ projectRef, flowId, end, home, service }: Props) {
  return (
    <span className={styles.endRow}>
      <Link href={ROUTES.projectConnectionNode(projectRef, end ? end.key : service.id, flowId)} className={styles.end}>
        <KindMark type={end ? end.type : "service"} size={13} />
        {end ? <EndName end={end} whole /> : <span className={styles.names}>{service.name}</span>}
        {home && <span className={styles.home}>{home}</span>}
      </Link>
      <EditButton target={end ? targetOf(end) : { type: "service", id: service.id }} name={end ? end.label : service.name} />
    </span>
  );
}
