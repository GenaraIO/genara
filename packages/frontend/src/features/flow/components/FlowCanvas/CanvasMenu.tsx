"use client";

import { useEffect } from "react";
import { Combine, Split, Trash2 } from "lucide-react";
import { ContextMenu, useContextMenuOpen } from "@/components/ui";
import { translate } from "@/i18n";

export type CanvasMenuTarget = { nodes: string[]; edges: string[]; x: number; y: number };

// Edges touching a deleted box go with it, so they only get named when nothing else is selected.
const deleteLabel = ({ nodes, edges }: CanvasMenuTarget) => {
  if (nodes.length > 0)
    return nodes.length === 1
      ? translate("flow", "menu.deleteElement")
      : translate("flow", "menu.deleteElements", { count: nodes.length });
  return edges.length === 1 ? translate("flow", "menu.deleteEdge") : translate("flow", "menu.deleteEdges", { count: edges.length });
};

interface CanvasMenuProps {
  target: CanvasMenuTarget | null;
  /** True when the boxes show one element and may become one. */
  canMerge: (nodes: string[]) => boolean;
  /** True when the box has more than one edge to split apart. */
  canSplit: (node: string) => boolean;
  onDelete: (target: CanvasMenuTarget) => void;
  onMerge: (nodes: string[]) => void;
  onSplit: (node: string) => void;
}

function CanvasMenuContent({ target, canMerge, canSplit, onDelete, onMerge, onSplit }: CanvasMenuProps) {
  const open = useContextMenuOpen();

  useEffect(() => {
    if (target) open(target.x, target.y);
  }, [target, open]);

  if (!target) return null;
  const single = target.nodes.length === 1 ? target.nodes[0] : undefined;

  return (
    <ContextMenu.Content>
      {target.nodes.length > 1 && canMerge(target.nodes) ? (
        <ContextMenu.Item icon={<Combine size={14} />} onClick={() => onMerge(target.nodes)}>
          {translate("flow", "menu.merge")}
        </ContextMenu.Item>
      ) : null}
      {single && canSplit(single) ? (
        <ContextMenu.Item icon={<Split size={14} />} onClick={() => onSplit(single)}>
          {translate("flow", "menu.split")}
        </ContextMenu.Item>
      ) : null}
      <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={() => onDelete(target)}>
        {deleteLabel(target)}
      </ContextMenu.DestructiveItem>
    </ContextMenu.Content>
  );
}

/** Right-click menu for boxes and edges; the canvas reports what to act on, this opens at the pointer. */
export default function CanvasMenu(props: CanvasMenuProps) {
  return (
    <ContextMenu>
      <CanvasMenuContent {...props} />
    </ContextMenu>
  );
}
