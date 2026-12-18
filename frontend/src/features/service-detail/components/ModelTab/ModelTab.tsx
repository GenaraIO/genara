"use client";

import Link from "next/link";
import { Cylinder } from "lucide-react";
import { useResources, type ResourceResponse } from "@/features/database";
import { errorText, useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import type { ServiceView } from "../../useServiceView";
import { EmptyTab } from "../shared";
import styles from "./ModelTab.module.scss";

type Props = { view: ServiceView; projectId: string; projectRef: ProjectRef };

export default function ModelTab({ view, projectId, projectRef }: Props) {
  const t = useT("serviceDetail");
  const serviceId = view.service.id;
  const databases = useResources(projectId, "databases");
  const uses = (list: ResourceResponse[] | undefined) =>
    (list ?? []).flatMap((resource) => {
      const entry = resource.access.find((each) => each.serviceId === serviceId);
      return entry ? [{ resource, level: entry.level }] : [];
    });
  const usedDatabases = uses(databases.data);

  if (databases.isError) return <p className={styles.loadError}>{errorText("ERR_CLIENT_DATABASE_LOAD_FAILED")}</p>;
  if (usedDatabases.length === 0 && !databases.isLoading) {
    return (
      <EmptyTab
        icon={<Cylinder size={20} strokeWidth={1.6} />}
        title={t("model.emptyTitle")}
        text={t("model.emptyText")}
        example={t("model.example")}
      >
        <Link className="secondary-button small-button" href={ROUTES.projectDatabases(projectRef)}>
          {t("model.open")}
        </Link>
      </EmptyTab>
    );
  }

  return (
    <ul className={styles.list} aria-label={t("model.list")}>
      {usedDatabases.map(({ resource, level }) => (
        <li key={resource.id}>
          <Link className={styles.row} href={ROUTES.projectDatabase(projectRef, resource.id)}>
            <Cylinder size={16} strokeWidth={1.8} />
            <span className={styles.name}>{resource.name}</span>
            <span className={styles.level}>{level === "readwrite" ? t("model.readwrite") : t("model.read")}</span>
            {resource.tables !== undefined && <span className={styles.count}>{t("model.tables", { count: resource.tables })}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
