"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { EditProvider } from "@/features/element";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { useConnectionGraph } from "@/features/graph/useConnectionGraph";
import SaveBar from "./SaveBar";
import styles from "./ConnectionsFrame.module.scss";

type Props = { projectId: string; projectRef: ProjectRef; children: ReactNode };

/** What every connection page has around it: the numbers, the way between the views, and the unsaved changes. */
export default function ConnectionsFrame({ projectId, projectRef, children }: Props) {
  const t = useT("connection");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { data } = useConnectionGraph(projectId);
  const unflowed = data?.edges.filter((edge) => edge.flows.length === 0).length ?? 0;
  const onAccess = pathname.endsWith("/connections/access");
  const onActors = pathname.endsWith("/connections/actors");
  const onlyUnflowed = onAccess && searchParams.get("unflowed") === "true";

  const unfinished = data?.loose.size ?? 0;
  const onUnfinished = pathname.endsWith("/connections") && searchParams.get("unfinished") === "true";

  const views = [
    { label: t("page.graph"), href: ROUTES.projectConnections(projectRef), active: !onAccess && !onActors },
    { label: t("page.access"), href: ROUTES.projectAccess(projectRef), active: onAccess },
    { label: t("page.actors"), href: ROUTES.projectActors(projectRef), active: onActors },
  ];

  return (
    <div className={styles.frame}>
      <PageHeader
        title={t("page.title")}
        subtitle={
          data
            ? [
                t("page.workloads", { count: data.graph.workloads.length }),
                t("page.services", { count: data.graph.services.length }),
                t("page.connections", { count: data.edges.length }),
              ].join(" · ")
            : t("loading")
        }
        actions={
          <>
            {unfinished > 0 && (
              <Link
                href={onUnfinished ? ROUTES.projectConnections(projectRef) : ROUTES.projectUnfinished(projectRef)}
                className={`${styles.warning} ${onUnfinished ? styles.warningActive : ""}`}
                aria-current={onUnfinished ? "true" : undefined}
                title={t("loose.hint")}>
                <TriangleAlert size={13} aria-hidden />
                {t("page.unfinished", { count: unfinished })}
              </Link>
            )}
            {unflowed > 0 && (
              <Link
                href={ROUTES.projectAccess(projectRef, { unflowed: !onlyUnflowed })}
                className={`${styles.warning} ${onlyUnflowed ? styles.warningActive : ""}`}
                aria-current={onlyUnflowed ? "true" : undefined}
                title={t("page.unflowedHint")}>
                <TriangleAlert size={13} aria-hidden />
                {t("page.unflowed", { count: unflowed })}
              </Link>
            )}
            <nav className={styles.views} aria-label={t("page.views")}>
              {views.map((view) => (
                <Link key={view.href} href={view.href} className={view.active ? styles.viewActive : undefined} aria-current={view.active ? "page" : undefined}>
                  {view.label}
                </Link>
              ))}
            </nav>
          </>
        }
      />
      <div className={styles.body}>
        <EditProvider projectId={projectId}>{children}</EditProvider>
      </div>
      <SaveBar projectId={projectId} data={data} />
    </div>
  );
}
