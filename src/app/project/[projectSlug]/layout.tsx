"use client";

import { ReactNode, use, useEffect } from "react";
import styles from "./layout.module.scss";
import { SidebarNavigation } from "@/components/layout";
import {
  isProjectUnavailable,
  ProjectIdProvider,
  pickSkeletonVariant,
  ProjectSkeleton,
  ProjectUnavailable,
  useProject,
  useProjectAddress,
} from "@/features/project";
import { useAssistantScope } from "@/features/assistant";
import { PluginPageSkeleton } from "@/features/plugin";
import { SIDEBAR_DRAWER_QUERY, useLayoutStore } from "@/store/layoutStore";
import { NavigationItem } from "@/components/layout/SidebarNavigation/SidebarNavigation";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { useT, type Translate } from "@/i18n";
import {
  Bot,
  House,
  Layers,
  Cylinder,
  Database,
  Code,
  Zap,
  Cog,
  GitBranch,
  SlidersHorizontal,
  Package,
  Rocket,
  Cloud,
  Lock,
  Clock,
  Settings,
  Puzzle,
  Wrench,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";

interface ProjectLayoutProps {
  children: ReactNode;
  params: Promise<{ projectSlug: string }>;
}

const categories = ["main", "design", "operate", "ship", "extend"] as const;
type NavCategory = (typeof categories)[number];

const buildNavigationItems = (
  ref: ProjectRef,
  t: Translate<"layout">,
): (Omit<NavigationItem, "category"> & { category: NavCategory })[] => [
  {
    id: "overview",
    label: t("nav.overview"),
    category: "main",
    pathname: ROUTES.projectOverview(ref),
    icon: <House size={18} />,
  },
  {
    id: "assistant",
    label: t("nav.assistant"),
    category: "main",
    pathname: ROUTES.projectAssistant(ref),
    icon: <Bot size={18} />,
  },
  {
    id: "services",
    label: t("nav.services"),
    category: "design",
    pathname: ROUTES.projectServices(ref),
    icon: <Layers size={18} />,
  },
  {
    id: "data-types",
    label: t("nav.dataTypes"),
    category: "design",
    pathname: ROUTES.projectDataTypes(ref),
    icon: <Database size={18} />,
  },
  {
    id: "databases",
    label: t("nav.databases"),
    category: "design",
    pathname: ROUTES.projectDatabases(ref),
    icon: <Cylinder size={18} />,
  },
  {
    id: "endpoints",
    label: t("nav.endpoints"),
    category: "design",
    pathname: ROUTES.projectEndpoints(ref),
    icon: <Code size={18} />,
  },
  {
    id: "tools",
    label: t("nav.tools"),
    category: "design",
    pathname: ROUTES.projectTools(ref),
    icon: <Wrench size={18} />,
  },
  {
    id: "events",
    label: t("nav.events"),
    category: "design",
    pathname: ROUTES.projectEvents(ref),
    icon: <Zap size={18} />,
  },
  {
    id: "processes",
    label: t("nav.processes"),
    category: "design",
    pathname: ROUTES.projectProcesses(ref),
    icon: <Cog size={18} />,
  },
  {
    id: "workflows",
    label: t("nav.workflows"),
    category: "design",
    pathname: ROUTES.projectWorkflows(ref),
    icon: <GitBranch size={18} />,
  },
  {
    id: "variables",
    label: t("nav.variables"),
    category: "operate",
    pathname: ROUTES.projectEnvironmentVariables(ref),
    icon: <SlidersHorizontal size={18} />,
  },
  {
    id: "access",
    label: t("nav.access"),
    category: "operate",
    pathname: ROUTES.projectAccess(ref),
    icon: <Lock size={18} />,
  },
  {
    id: "export",
    label: t("nav.export"),
    category: "ship",
    pathname: ROUTES.projectExport(ref),
    icon: <Package size={18} />,
  },
  {
    id: "deployment",
    label: t("nav.deployment"),
    category: "ship",
    pathname: ROUTES.projectDeployment(ref),
    icon: <Rocket size={18} />,
  },
  {
    id: "infrastructure",
    label: t("nav.infrastructure"),
    category: "ship",
    pathname: ROUTES.projectInfrastructure(ref),
    icon: <Cloud size={18} />,
  },
  {
    id: "history",
    label: t("nav.history"),
    category: "ship",
    pathname: ROUTES.projectHistory(ref),
    icon: <Clock size={18} />,
  },
  {
    id: "settings",
    label: t("nav.settings"),
    category: "operate",
    pathname: ROUTES.projectSettings(ref),
    icon: <Settings size={18} />,
  },
  {
    id: "plugins",
    label: t("nav.plugins"),
    category: "extend",
    pathname: ROUTES.projectPlugins(ref),
    icon: <Puzzle size={18} />,
  },
];

function PageSkeleton({ pathname }: { pathname: string }) {
  const variant = pickSkeletonVariant(pathname);
  return variant === "plugins" ? <PluginPageSkeleton /> : <ProjectSkeleton variant={variant} />;
}

export default function ProjectLayout({ children, params }: ProjectLayoutProps) {
  const { projectSlug } = use(params);
  const t = useT("layout");
  const pathname = usePathname();
  const router = useRouter();
  const { isSidebarCollapsed, isDrawerOpen, setDrawerOpen } = useLayoutStore();

  const address = useProjectAddress(projectSlug);
  const projectId = address.projectId;
  const { error: projectError, isPending: projectPending } = useProject(projectId);

  const setAssistantProject = useAssistantScope((state) => state.setProjectId);

  useEffect(() => {
    setAssistantProject(projectId);
    return () => setAssistantProject("");
  }, [projectId, setAssistantProject]);

  useEffect(() => setDrawerOpen(false), [pathname, setDrawerOpen]);

  useEffect(() => {
    const query = window.matchMedia(SIDEBAR_DRAWER_QUERY);
    const close = () => setDrawerOpen(false);
    query.addEventListener("change", close);
    return () => query.removeEventListener("change", close);
  }, [setDrawerOpen]);

  const error = address.error ?? projectError;
  const isPending = address.isPending || (Boolean(projectId) && projectPending);
  const ref = address.ref;

  useEffect(() => {
    if (!projectId || ref === address.requested) return;
    router.replace(pathname.replace(`/project/${address.requested}`, `/project/${ref}`));
  }, [projectId, ref, address.requested, pathname, router]);

  // One check for all sub-routes: the sidebar navigates within a project the user cannot open.
  if (isProjectUnavailable(error)) {
    return (
      <div className={styles.unavailable}>
        <ProjectUnavailable />
      </div>
    );
  }

  return (
    <div className={styles.layoutContainer}>
      <div className={styles.mainContainer}>
        <div
          data-collapsible-sidebar
          data-drawer={isDrawerOpen ? "open" : "closed"}
          className={`${styles.sidebar} ${isSidebarCollapsed && !isDrawerOpen ? styles.collapsed : ""}`}>
          <SidebarNavigation
            navigationItems={buildNavigationItems(ref, t)}
            categories={categories}
            hiddenCategoryLabels={["main"]}
            isCollapsed={isSidebarCollapsed && !isDrawerOpen}
          />
        </div>
        {isDrawerOpen && (
          <button
            type="button"
            className={styles.drawerBackdrop}
            aria-label={t("header.hideSidebar")}
            onClick={() => setDrawerOpen(false)}
          />
        )}

        {/* No children before the project is known to exist, or they flash a project the next frame removes. */}
        <main className={styles.content} data-presence-scroll>
          {isPending ? (
            <PageSkeleton pathname={pathname} />
          ) : (
            <ProjectIdProvider projectId={projectId}>{children}</ProjectIdProvider>
          )}
        </main>
      </div>
    </div>
  );
}
