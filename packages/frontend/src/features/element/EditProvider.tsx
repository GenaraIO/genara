"use client";

import { useState, type ReactNode } from "react";
import { EditContext } from "@/features/graph/components/EditButton";
import type { EditTarget } from "@/features/graph/target";
import EditElementDialog from "./EditElementDialog";

/** Below it, every EditButton opens the dialog of its element in place: the picture around it stays as it is. */
export default function EditProvider({ projectId, children }: { projectId: string; children: ReactNode }) {
  const [target, setTarget] = useState<EditTarget | null>(null);
  return (
    <EditContext.Provider value={setTarget}>
      {children}
      {target && <EditElementDialog key={`${target.type}:${target.id}`} projectId={projectId} target={target} onClose={() => setTarget(null)} />}
    </EditContext.Provider>
  );
}
