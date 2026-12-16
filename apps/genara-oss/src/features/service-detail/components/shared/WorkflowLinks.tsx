"use client";

import type { WorkflowRef } from "../../useServiceView";
import type { ServiceActions } from "./actions";
import styles from "./shared.module.scss";

type Props = { workflows: WorkflowRef[]; actions: ServiceActions };

export default function WorkflowLinks({ workflows, actions }: Props) {
  return (
    <span className={styles.workflowLinks}>
      {workflows.map((workflow) => (
        <button
          key={workflow.id}
          type="button"
          className={styles.workflowLink}
          title={workflow.name}
          onClick={() => actions.openWorkflow(workflow.id)}>
          {workflow.name}
        </button>
      ))}
    </span>
  );
}
