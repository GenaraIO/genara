"use client";

import { createContext, useContext } from "react";
import { Pencil } from "lucide-react";
import { useT } from "@/i18n";
import type { EditTarget } from "../target";
import styles from "./EditButton.module.scss";

export const EditContext = createContext<((target: EditTarget) => void) | undefined>(undefined);

/** Opens the dialog of an element in place: the picture around it stays as it is. */
export const useEdit = () => useContext(EditContext);

type Props = {
  /** Nothing to edit, nothing to press. */
  target?: EditTarget;
  name: string;
  /** With its word, where there is room; else the pencil that shows when the pointer is on what it belongs to. */
  labelled?: boolean;
};

export default function EditButton({ target, name, labelled = false }: Props) {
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
