"use client";

import { use, type ReactNode } from "react";
import { DatabaseList } from "@/features/database";
import { useProjectAddress, useProjectId } from "@/features/project";

type LayoutProps = { children: ReactNode; params: Promise<{ projectSlug: string }> };

// The list stays mounted underneath: a database opens over it as a dialog at /databases/<name>.
export default function DatabasesLayout({ children, params }: LayoutProps) {
  const { projectSlug } = use(params);
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  return (
    <>
      <DatabaseList projectId={projectId} projectRef={ref} />
      {children}
    </>
  );
}
