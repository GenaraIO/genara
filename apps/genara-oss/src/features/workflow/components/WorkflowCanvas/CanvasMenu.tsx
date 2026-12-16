"use client";

import { useEffect } from "react";
import { Trash2 } from "lucide-react";
import { ContextMenu, useContextMenuOpen } from "@/components/ui";
import { translate } from "@/i18n";

export type CanvasMenuTarget = { elements: string[]; connectors: string[]; x: number; y: number };

// Connections touching a deleted element go with it, so they only get named when nothing else is selected.
const deleteLabel = ({ elements, connectors }: CanvasMenuTarget) => {
  if (elements.length > 0)
    return elements.length === 1
      ? translate("workflow", "menu.deleteElement")
      : translate("workflow", "menu.deleteElements", { count: elements.length });
  return connectors.length === 1
    ? translate("workflow", "menu.deleteConnection")
    : translate("workflow", "menu.deleteConnections", { count: connectors.length });
};

interface CanvasMenuProps {
  target: CanvasMenuTarget | null;
  onDelete: (target: CanvasMenuTarget) => void;
}

function CanvasMenuContent({ target, onDelete }: CanvasMenuProps) {
  const open = useContextMenuOpen();

  useEffect(() => {
    if (target) open(target.x, target.y);
  }, [target, open]);

  if (!target) return null;

  return (
    <ContextMenu.Content>
      <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={() => onDelete(target)}>
        {deleteLabel(target)}
      </ContextMenu.DestructiveItem>
    </ContextMenu.Content>
  );
}

/** Right-click menu for nodes and edges; the canvas reports what to delete, this opens at the pointer. */
export default function CanvasMenu(props: CanvasMenuProps) {
  return (
    <ContextMenu>
      <CanvasMenuContent {...props} />
    </ContextMenu>
  );
}
