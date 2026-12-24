"use client";

import { memo, useContext } from "react";
import { Handle, Position, useConnection, type NodeProps } from "@xyflow/react";
import { Clock, Code, Cog, Cylinder, TriangleAlert, User, Wrench, Zap } from "lucide-react";
import { Tooltip } from "@/components/ui";
import { useT } from "@/i18n";
import { methodBadgeClassName } from "@/utils/methodBadge";
import type { FlowNode as FlowNodeType } from "../../canvas";
import { NodeOpenContext } from "./nodeOpen";
import styles from "./FlowCanvas.module.scss";

const KIND = {
  endpoint: { Icon: Code, className: styles.kindEndpoint },
  function: { Icon: Cog, className: styles.kindFunction },
  event: { Icon: Zap, className: styles.kindEvent },
  actor: { Icon: User, className: styles.kindActor },
  database: { Icon: Cylinder, className: styles.kindDatabase },
  cronJob: { Icon: Clock, className: styles.kindCronjob },
  externalTool: { Icon: Wrench, className: styles.kindExternalTool },
} as const;

// The server labels an endpoint "<METHOD> <path>"; the method moves into the header.
function splitEndpoint(label: string): { method?: string; title: string } {
  const space = label.indexOf(" ");
  return space > 0 ? { method: label.slice(0, space), title: label.slice(space + 1) } : { title: label };
}

// Kinds that have somewhere to go.
const OPENABLE = new Set(["endpoint", "event", "function", "database", "externalTool"]);

const connectionInProgress = (connection: { inProgress: boolean }) => connection.inProgress;

function FlowNode({ data, selected }: NodeProps<FlowNodeType>) {
  const t = useT("flow");
  const connecting = useConnection(connectionInProgress);
  const openNode = useContext(NodeOpenContext);
  const canOpen = Boolean(openNode) && OPENABLE.has(data.kind) && !data.missing;
  const kind = KIND[data.kind];
  const { method, title } = data.kind === "endpoint" ? splitEndpoint(data.label) : { method: undefined, title: data.label };
  const shownTitle = title || t(`missing.${data.kind}`);
  const sub = data.missing ? t("missing.gone") : data.detail;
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
            {method ? <span className={`${styles[methodBadgeClassName(method)] ?? ""} ${styles.nodeMethod}`}>{method}</span> : null}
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

export default memo(FlowNode);
