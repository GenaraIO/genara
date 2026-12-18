"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Header } from "@/components/layout";
import { useProjectAddress, useProjects } from "@/features/project";
import { CommandPalette } from "@/features/search";
import { useLayoutStore } from "@/store/layoutStore";
import { type ProjectRef } from "@/utils/routes";

export default function HeaderWrapper() {
  const pathname = usePathname();
  const router = useRouter();
  const { isSidebarCollapsed, toggleSidebar } = useLayoutStore();

  const [, slug] = pathname.match(/^\/project\/([^/]+)/) ?? [];
  const address = useProjectAddress(slug ?? "");
  const currentProjectRef = slug ? address.ref : undefined;
  const isProjectPage = !!currentProjectRef;

  // Off project pages the header reads only what is already cached.
  const { data: projects } = useProjects({ enabled: isProjectPage });

  const [isSearchOpen, setIsSearchOpen] = useState(false);

  useEffect(() => {
    if (!isProjectPage) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isProjectPage]);

  const handleProjectChange = (ref: ProjectRef) => {
    router.push(`/project/${ref}`);
  };

  return (
    <>
      <Header
        projects={projects}
        currentProjectRef={currentProjectRef}
        onProjectChange={handleProjectChange}
        onToggleSidebar={isProjectPage ? toggleSidebar : undefined}
        isSidebarCollapsed={isSidebarCollapsed}
        onOpenSearch={isProjectPage ? () => setIsSearchOpen(true) : undefined}
      />
      {isSearchOpen && address.projectId && currentProjectRef && (
        <CommandPalette
          projectId={address.projectId}
          projectRef={currentProjectRef}
          onClose={() => setIsSearchOpen(false)}
        />
      )}
    </>
  );
}
