"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useProject } from "@/features/project";
import { useT, type Translate } from "@/i18n";
import { formatTimeAgo } from "@/utils/dateTime/time-formater";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import type { ServiceView } from "../../useServiceView";
import type { ServiceActions } from "../shared";
import HeaderActions from "./HeaderActions";
import ServiceDescription from "./ServiceDescription";
import ServicePager from "./ServicePager";
import styles from "./ServiceHeader.module.scss";

type Props = { view: ServiceView; projectId: string; projectRef: ProjectRef; actions: ServiceActions };

function lastChange(view: ServiceView, t: Translate<"serviceDetail">): string {
  const latest = view.activity[0];
  if (!latest) return t("header.lastChange", { ago: formatTimeAgo(view.service.updatedAt) });
  return t("header.lastChangeBy", { ago: formatTimeAgo(latest.createdAt), actor: view.actorName(latest.actorId) });
}

export default function ServiceHeader({ view, projectId, projectRef, actions }: Props) {
  const t = useT("serviceDetail");
  const { service } = view;
  const { data: project } = useProject(projectId);

  return (
    <header className={styles.header}>
      <div className={styles.topRow}>
        <Link href={ROUTES.projectServices(projectRef)} className={styles.backLink}>
          <ArrowLeft size={15} />
          {project?.name ? t("header.projectServices", { project: project.name }) : t("header.services")}
        </Link>
        <ServicePager projectId={projectId} projectRef={projectRef} service={service} services={view.services} />
      </div>

      <div className={styles.identityRow}>
        <div className={styles.identity}>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>{service.name}</h1>
            {service.baseUrl && (
              <span className={styles.basePath} title={service.baseUrl}>
                {service.baseUrl}
              </span>
            )}
          </div>
          {service.description && <ServiceDescription text={service.description} />}
          <div className={styles.meta}>{lastChange(view, t)}</div>
        </div>
        <HeaderActions projectId={projectId} projectRef={projectRef} service={service} actions={actions} />
      </div>
    </header>
  );
}
