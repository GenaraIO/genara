"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { ElementTypeName } from "@core/schemas/flow";
import { ContextMenu } from "@/components/ui";
import { KIND_ICON } from "@/features/connection/components/RefChip";
import { useT } from "@/i18n";
import NewElementDialog, { type NewElement } from "./NewElementDialog";

type Props = {
  projectId: string;
  label: string;
  /** What it is for, where the label alone does not say it. */
  hint?: string;
  types: readonly ElementTypeName[];
  onCreated: (element: NewElement) => void;
};

/** A button that asks for the kind of the new element and opens its dialog. */
export default function NewElementMenu({ projectId, label, hint, types, onCreated }: Props) {
  const t = useT("connection");
  const [type, setType] = useState<ElementTypeName | null>(null);
  return (
    <>
      <ContextMenu>
        <ContextMenu.Trigger trigger="click" align="end">
          <button type="button" className="secondary-button small-button" title={hint} aria-haspopup="menu">
            <Plus size={14} /> {label}
          </button>
        </ContextMenu.Trigger>
        <ContextMenu.Content>
          {types.map((entry) => {
            const Icon = KIND_ICON[entry];
            return (
              <ContextMenu.Item key={entry} icon={<Icon size={14} />} onClick={() => setType(entry)}>
                {t(`kind.${entry}`)}
              </ContextMenu.Item>
            );
          })}
        </ContextMenu.Content>
      </ContextMenu>
      {type && <NewElementDialog projectId={projectId} type={type} onCreated={onCreated} onClose={() => setType(null)} />}
    </>
  );
}
