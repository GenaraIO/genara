"use client";

import type { FlowRef } from "../../useServiceView";
import type { ServiceActions } from "./actions";
import styles from "./shared.module.scss";

type Props = { flows: FlowRef[]; actions: ServiceActions };

export default function FlowLinks({ flows, actions }: Props) {
  return (
    <span className={styles.flowLinks}>
      {flows.map((flow) => (
        <button key={flow.id} type="button" className={styles.flowLink} title={flow.name} onClick={() => actions.openFlow(flow.id)}>
          {flow.name}
        </button>
      ))}
    </span>
  );
}
