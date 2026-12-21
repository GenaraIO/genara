"use client";

import { use, useCallback, useState } from "react";
import styles from "./page.module.scss";
import { useServices } from "@/features/service";
import { useProject, useProjectId } from "@/features/project";
import { projectRef } from "@/utils/routes";
import { PageHeader } from "@/components/layout";
import { Tabs } from "@/components/ui";
import {
  useExportHistory,
  ExportHistoryTable,
  NewExportPanel,
  RecentExports,
} from "@/features/export";
import { toast } from "@/store/toastStore";
import { useT } from "@/i18n";

interface PageProps {
  params: Promise<{ projectSlug: string }>;
}

export default function ProjectExportPage({ params }: PageProps) {
  const { projectSlug } = use(params);
  const t = useT("pages");
  const projectId = useProjectId();
  const { data: project } = useProject(projectId);
  // The URL slug can be an alias; the command line names the project by its current slug.
  const slug = project?.slug ?? projectSlug;
  const { data: services = [] } = useServices(projectId);
  // Same query key the history tab starts on, so this is the cache, not a second request.
  const { total: runCount } = useExportHistory(projectId);

  const [tab, setTab] = useState("new");

  // Stable: ExportRunButton has it in effect deps, so a fresh function would loop the error effect.
  const showError = useCallback((message: string) => {
    toast.error(message);
  }, []);

  return (
    <div className={styles.container}>
      <PageHeader
        title={t("export.title")}
        subtitle={t("export.subtitle")}
      />

      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List label={t("export.title")} variant="underline">
          <Tabs.Tab value="new">{t("export.new")}</Tabs.Tab>
          <Tabs.Tab value="history">
            {t("export.history")}
            {runCount > 0 && <Tabs.Count>{runCount}</Tabs.Count>}
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="new" className={styles.panel}>
          <div className={styles.columns}>
            <NewExportPanel
              projectId={projectId}
              projectRef={projectRef(slug)}
              projectSlug={slug}
              folder={project?.folder}
              serviceCount={services.length}
              onError={showError}
            />
            <RecentExports
              projectId={projectId}
              projectLabel={t("export.wholeProject")}
              onShowAll={() => setTab("history")}
            />
          </div>
        </Tabs.Panel>

        <Tabs.Panel value="history" className={styles.panel}>
          <ExportHistoryTable
            projectId={projectId}
            projectLabel={t("export.wholeProject")}
          />
        </Tabs.Panel>
      </Tabs.Root>
    </div>
  );
}
