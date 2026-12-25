"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { useT } from "@/i18n";
import EditElementDialog, { type EditTarget } from "./EditElementDialog";
import styles from "./editing.module.scss";

const EditContext = createContext<((target: EditTarget) => void) | undefined>(undefined);

/** Opens the dialog of an element in place: the picture around it stays as it is. */
export const useEdit = () => useContext(EditContext);

export function EditProvider({ projectId, children }: { projectId: string; children: ReactNode }) {
  const [target, setTarget] = useState<EditTarget | null>(null);
  return (
    <EditContext.Provider value={setTarget}>
      {children}
      {target && <EditElementDialog key={`${target.type}:${target.id}`} projectId={projectId} target={target} onClose={() => setTarget(null)} />}
    </EditContext.Provider>
  );
}

type Props = {
  /** Nothing to edit, nothing to press. */
  target?: EditTarget;
  name: string;
  /** With its word, where there is room; else the pencil that shows when the pointer is on what it belongs to. */
  labelled?: boolean;
};

export function EditButton({ target, name, labelled = false }: Props) {
  const t = useT("connection");
  const edit = useEdit();
  if (!edit || !target) return null;
  const label = t("edit.open", { name });
  return (
    <button
      type="button"
      className={labelled ? `secondary-button small-button ${styles.labelled}` : `${styles.pencil} nodrag nopan`}
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        edit(target);
      }}>
      <Pencil size={labelled ? 14 : 12} aria-hidden />
      {labelled && t("edit.label")}
    </button>
  );
}
