"use client";

import Link from "next/link";
import type { ServiceResponse } from "@/features/service";
import type { EndpointResponse } from "@/features/endpoint";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { useT } from "@/i18n";
import { formatTimeAgo } from "@/utils/dateTime/time-formater";
import OverviewCard from "./OverviewCard";
import styles from "./ProjectOverview.module.scss";

const VISIBLE_SERVICES = 6;

export default function ServicesCard({
  services,
  endpointsByService,
  projectRef,
  onCreate,
}: {
  services: ServiceResponse[];
  endpointsByService: Record<string, EndpointResponse[]>;
  projectRef: ProjectRef;
  onCreate: () => void;
}) {
  const t = useT("overview");
  const byLastChange = [...services].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );

  return (
    <OverviewCard label={t("services.title")}>
      <OverviewCard.Header title={t("services.title")} count={services.length}>
        {services.length > 0 && (
          <button type="button" className={styles.cardAction} onClick={onCreate}>
            {t("services.new")}
          </button>
        )}
      </OverviewCard.Header>

      {services.length === 0 ? (
        <OverviewCard.Empty
          title={t("services.emptyTitle")}
          text={t("services.emptyText")}>
          <button type="button" className={styles.buttonPrimary} onClick={onCreate}>
            {t("services.newShort")}
          </button>
        </OverviewCard.Empty>
      ) : (
        <>
          {byLastChange.slice(0, VISIBLE_SERVICES).map((service) => (
            <Link
              key={service.id}
              href={ROUTES.projectService(projectRef, service.id)}
              className={styles.serviceRow}
              title={service.name}>
              <span className={styles.serviceIdentity}>
                <span className={styles.serviceName}>{service.name}</span>
                {service.baseUrl && <span className={styles.servicePrefix}>{service.baseUrl}</span>}
              </span>
              <span className={styles.cell}>
                {t("services.endpoints", { count: (endpointsByService[service.id] ?? []).length })}
              </span>
              <span className={styles.cellMuted}>{formatTimeAgo(service.updatedAt)}</span>
            </Link>
          ))}
          {services.length > VISIBLE_SERVICES && (
            <Link href={ROUTES.projectServices(projectRef)} className={styles.cardFooter}>
              {t("services.all", { count: services.length })}
            </Link>
          )}
        </>
      )}
    </OverviewCard>
  );
}
