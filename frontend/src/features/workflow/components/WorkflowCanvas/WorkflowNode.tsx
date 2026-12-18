"use client";

import { memo, useContext } from "react";
import { Handle, Position, useConnection, type NodeProps } from "@xyflow/react";
import { Clock, Code, Cog, Cylinder, Server, TriangleAlert, User, Wrench, Zap } from "lucide-react";
import { Tooltip } from "@/components/ui";
import { hasMessage, useT, type MessageKey } from "@/i18n";
import { methodBadgeClassName } from "@/utils/methodBadge";
import type { WorkflowNode as WorkflowNodeType } from "../../flow";
import { NodeOpenContext } from "./nodeOpen";
import styles from "./WorkflowCanvas.module.scss";

const KIND = {
  endpoint: { Icon: Code, className: styles.kindEndpoint },
  event: { Icon: Zap, className: styles.kindEvent },
  process: { Icon: Cog, className: styles.kindProcess },
  actor: { Icon: User, className: styles.kindActor },
  database: { Icon: Cylinder, className: styles.kindDatabase },
  cronJob: { Icon: Clock, className: styles.kindCronjob },
  service: { Icon: Server, className: styles.kindService },
  externalTool: { Icon: Wrench, className: styles.kindExternalTool },
} as const;

// project-service labels an endpoint "<METHOD> <path>"; the method moves into the header.
function splitEndpoint(label: string): { method?: string; title: string } {
  const space = label.indexOf(" ");
  return space > 0 ? { method: label.slice(0, space), title: label.slice(space + 1) } : { title: label };
}

// Kinds that have somewhere to go; actors are defined in the workflow itself.
const OPENABLE = new Set(["endpoint", "event", "process", "database"]);

const connectionInProgress = (connection: { inProgress: boolean }) => connection.inProgress;

function WorkflowNode({ data, selected }: NodeProps<WorkflowNodeType>) {
  const t = useT("workflow");
  const connecting = useConnection(connectionInProgress);
  const openNode = useContext(NodeOpenContext);
  const canOpen = Boolean(openNode) && OPENABLE.has(data.kind) && Boolean(data.refId) && !data.missing;
  const kind = KIND[data.kind];
  const { method, title } =
    data.kind === "endpoint" ? splitEndpoint(data.label) : { method: undefined, title: data.label };
  const shownTitle = title || t(`missing.${data.kind}`);
  const named = data.kind === "actor";
  const sub = data.missing ? t(named ? "missing.name" : "missing.gone") : data.detail;
  // An event type this build does not know yet is shown as stored.
  const eventTypeKey = `eventBadge.${data.eventType}`;
  const eventType = hasMessage("workflow", eventTypeKey)
    ? t(eventTypeKey as MessageKey<"workflow">)
    : data.eventType;
  const classes = [
    styles.node,
    kind.className,
    data.missing ? styles.nodeMissing : "",
    selected ? styles.nodeSelected : "",
    connecting ? styles.nodeConnecting : "",
  ];

  return (
    <Tooltip>
      <Tooltip.Trigger>
        <div className={classes.join(" ")}>
          <Handle type="target" position={Position.Left} className={styles.handle} />

          <span className={styles.nodeHeader}>
            <span className={styles.nodeTile}>
              <kind.Icon size={11} strokeWidth={1.8} />
            </span>
            <span className={styles.nodeKind}>{t(`kind.${data.kind}`)}</span>
            {method ? (
              <span className={`${styles[methodBadgeClassName(method)] ?? ""} ${styles.nodeMethod}`}>
                {method}
              </span>
            ) : null}
            {data.kind === "event" && data.eventType ? (
              <span className={styles.nodeEventType}>{eventType}</span>
            ) : null}
            {data.missing ? <TriangleAlert size={12} className={styles.missingIcon} /> : null}
          </span>

          {canOpen ? (
            // nodrag nopan: pressing the link must not start a drag or select the node.
            <button
              type="button"
              className={`${styles.nodeTitle} ${styles.nodeTitleLink} nodrag nopan`}
              onClick={(event) => {
                event.stopPropagation();
                openNode?.(data);
              }}>
              {shownTitle}
            </button>
          ) : (
            <span className={styles.nodeTitle}>{shownTitle}</span>
          )}
          {sub ? <span className={styles.nodeSub}>{sub}</span> : null}

          <Handle type="source" position={Position.Right} className={styles.handle} />
        </div>
      </Tooltip.Trigger>
      <Tooltip.Content>{shownTitle}</Tooltip.Content>
    </Tooltip>
  );
}

export default memo(WorkflowNode);
