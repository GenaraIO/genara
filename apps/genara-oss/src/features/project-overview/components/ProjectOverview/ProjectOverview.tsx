"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useDataTypeReferences, useDataTypes } from "@/features/data-type";
import { useProjectEndpoints } from "@/features/endpoint";
import { useEnvironmentVariables } from "@/features/environment-variable";
import { useExportHistory } from "@/features/export";
import { hasUpdate, isInstalled, usePlugins } from "@/features/plugin";
import { useProject, useProjectActivity, type ActivityFeedEntry } from "@/features/project";
import { ServiceModal, useServices } from "@/features/service";
import { ErrorBoundary } from "@/components/ui";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { formatTimeAgo } from "@/utils/dateTime/time-formater";
import { errorText, useT } from "@/i18n";
import {
  attentionItems,
  countToday,
  endpointsWithoutDescription,
  groupActivity,
  variablesWithoutValue,
} from "../../overview";
import ActivityCard, { type ActorView } from "./ActivityCard";
import AttentionCard from "./AttentionCard";
import GetStartedCard from "./GetStartedCard";
import LastExportCard from "./LastExportCard";
import OverviewHeader from "./OverviewHeader";
import ServicesCard from "./ServicesCard";
import styles from "./ProjectOverview.module.scss";

const ACTIVITY_FETCH_LIMIT = 50;
const VISIBLE_ACTIVITY = 6;

type Count = { label: string; value: number; hint: string; href: string };

function CountStrip({ counts }: { counts: Count[] }) {
  const t = useT("overview");
  return (
    <nav className={styles.counts} aria-label={t("contents")}>
      {counts.map((count) => (
        <Link key={count.label} href={count.href} className={styles.count}>
          <span className={styles.countValue}>
            <span className={styles.countNumber}>{count.value}</span>
            <span className={styles.countLabel}>{count.label}</span>
          </span>
          <span className={styles.countHint}>{count.hint}</span>
        </Link>
      ))}
    </nav>
  );
}

export default function ProjectOverview({ projectId, projectRef }: { projectId: string; projectRef: ProjectRef }) {
  const t = useT("overview");
  const [creatingService, setCreatingService] = useState(false);

  const { data: project } = useProject(projectId);
  const { data: services = [], isError: servicesError } = useServices(projectId);
  const { data: dataTypes = [], isError: dataTypesError } = useDataTypes(projectId);
  const { data: dataTypeRefs = {} } = useDataTypeReferences(projectId);
  const serviceIds = useMemo(() => services.map((service) => service.id), [services]);
  const { endpointsByService, isError: endpointsError } = useProjectEndpoints(projectId, serviceIds);
  const { data: variables = [] } = useEnvironmentVariables(projectId);
  const { data: plugins = [] } = usePlugins(projectId);
  const { runs, error: exportError } = useExportHistory(projectId);
  const { data: activity = [], isError: activityError } = useProjectActivity(projectId, {
    limit: ACTIVITY_FETCH_LIMIT,
  });

  const actorOf = useCallback(
    (actorId: string | null): ActorView => {
      if (!actorId) return { label: t("actor.system"), isSelf: false };
      // history-service pseudonymises a deleted account's entries to this literal id.
      if (actorId === "deleted-user") return { label: t("actor.deleted"), isSelf: false };
      return { label: t("activity.you"), isSelf: true };
    },
    [t],
  );

  const allEndpoints = useMemo(() => Object.values(endpointsByService).flat(), [endpointsByService]);
  const serviceNames = useMemo(
    () => Object.fromEntries(services.map((service) => [service.id, service.name])),
    [services],
  );
  const serviceNameByEndpoint = useMemo(() => {
    const map = new Map<string, string>();
    for (const [serviceId, endpoints] of Object.entries(endpointsByService)) {
      for (const endpoint of endpoints) map.set(endpoint.id, serviceNames[serviceId] ?? "");
    }
    return map;
  }, [endpointsByService, serviceNames]);
  const serviceNameOf = useCallback(
    (entry: ActivityFeedEntry) =>
      entry.entityType === "ENDPOINT" ? serviceNameByEndpoint.get(entry.entityId) || undefined : undefined,
    [serviceNameByEndpoint],
  );

  const installed = plugins.filter(isInstalled);
  const pluginUpdates = installed.filter(hasUpdate);
  const lastExport = exportError ? undefined : runs[0];
  const missingVariables = variablesWithoutValue(variables).length;
  const undescribed = endpointsWithoutDescription(allEndpoints).length;
  const sharedTypes = dataTypes.filter((dataType) => (dataTypeRefs[dataType.id]?.length ?? 0) > 1).length;
  const latestServiceChange = services.reduce<string | null>(
    (latest, service) => (!latest || service.updatedAt > latest ? service.updatedAt : latest),
    null,
  );

  const groups = useMemo(() => groupActivity(activity).slice(0, VISIBLE_ACTIVITY), [activity]);
  const attention = attentionItems({ variables, endpoints: allEndpoints, pluginUpdates, lastExport });
  const isNew = services.length === 0 || dataTypes.length === 0;

  if (!project) return null;

  const counts: Count[] = [
    {
      label: t("count.services"),
      value: services.length,
      hint: latestServiceChange
        ? t("count.servicesChanged", { ago: formatTimeAgo(latestServiceChange) })
        : t("count.noneYet"),
      href: ROUTES.projectServices(projectRef),
    },
    {
      label: t("count.endpoints"),
      value: allEndpoints.length,
      hint:
        allEndpoints.length === 0
          ? t("count.fromServices")
          : undescribed > 0
            ? t("count.undescribed", { count: undescribed })
            : t("count.allDescribed"),
      href: ROUTES.projectEndpoints(projectRef),
    },
    {
      label: t("count.dataTypes"),
      value: dataTypes.length,
      hint:
        dataTypes.length === 0
          ? t("count.noneYet")
          : sharedTypes > 0
            ? t("count.shared", { count: sharedTypes })
            : t("count.noneShared"),
      href: ROUTES.projectDataTypes(projectRef),
    },
    {
      label: t("count.variables"),
      value: variables.length,
      hint:
        variables.length === 0
          ? t("count.noneYet")
          : missingVariables > 0
            ? t("count.withoutValue", { count: missingVariables })
            : t("count.allSet"),
      href: ROUTES.projectEnvironmentVariables(projectRef),
    },
    {
      label: t("count.plugins"),
      value: installed.length,
      hint:
        installed.length === 0
          ? t("count.noneInstalled")
          : pluginUpdates.length > 0
            ? t("count.updates", { count: pluginUpdates.length })
            : t("count.upToDate"),
      href: ROUTES.projectPlugins(projectRef),
    },
  ];

  return (
    <div className={styles.page}>
      {creatingService && <ServiceModal projectId={projectId} onClose={() => setCreatingService(false)} />}

      {/* One boundary per block: a card that crashes on unexpected data must not take the overview with it. */}
      <ErrorBoundary label="Overview header">
        <OverviewHeader project={project} projectRef={projectRef} />
      </ErrorBoundary>

      {(servicesError || dataTypesError || endpointsError) && (
        <p className={styles.errorText}>{errorText("ERR_CLIENT_PROJECT_OVERVIEW_LOAD_FAILED")}</p>
      )}

      <ErrorBoundary label="Overview counts">
        <CountStrip counts={counts} />
      </ErrorBoundary>

      <div className={styles.columns}>
        <div className={styles.column}>
          <ErrorBoundary label="Services">
            <ServicesCard
              services={services}
              endpointsByService={endpointsByService}
              projectRef={projectRef}
              onCreate={() => setCreatingService(true)}
            />
          </ErrorBoundary>
          <ErrorBoundary label="Recent activity">
            <ActivityCard
              groups={groups}
              todayCount={countToday(activity)}
              isError={activityError}
              projectRef={projectRef}
              actorOf={actorOf}
              serviceNameOf={serviceNameOf}
            />
          </ErrorBoundary>
        </div>
        <div className={styles.column}>
          {isNew && (
            <ErrorBoundary label="Get started">
              <GetStartedCard
                projectRef={projectRef}
                serviceCount={services.length}
                dataTypeCount={dataTypes.length}
                onCreateService={() => setCreatingService(true)}
              />
            </ErrorBoundary>
          )}
          {(!isNew || attention.length > 0) && (
            <ErrorBoundary label="Needs attention">
              <AttentionCard items={attention} projectRef={projectRef} />
            </ErrorBoundary>
          )}
          {!exportError && (
            <ErrorBoundary label="Last export">
              <LastExportCard
                run={lastExport}
                serviceCount={services.length}
                projectRef={projectRef}
              />
            </ErrorBoundary>
          )}
        </div>
      </div>
    </div>
  );
}
