"use client";

import { PageHeader, SettingsLayout, type SettingsNavGroup } from "@/components/layout";
import {
  ProjectDangerZone,
  ProjectDuplicate,
  ProjectGeneralSettings,
  useProjectId,
} from "@/features/project";
import { useT, type Translate } from "@/i18n";
import styles from "./page.module.scss";

const buildNav = (t: Translate<"pages">): SettingsNavGroup[] => [
  {
    label: t("settings.project"),
    description: t("settings.projectDescription"),
    items: [
      { id: "general", label: t("settings.general") },
      { id: "duplicate", label: t("settings.duplicate") },
      { id: "danger-zone", label: t("settings.danger") },
    ],
  },
];

// Not under /access: that route is the generated app's AccessEntry matrix, not Genara project access.
export default function ProjectSettingsPage() {
  const t = useT("pages");
  const projectId = useProjectId();
  return (
    <div className={styles.container}>
      <PageHeader
        title={t("settings.title")}
        subtitle={t("settings.subtitle")}
      />
      <SettingsLayout groups={buildNav(t)}>
        <SettingsLayout.Nav />
        <SettingsLayout.Content>
          <SettingsLayout.Section id="general" wide>
            <ProjectGeneralSettings projectId={projectId} />
          </SettingsLayout.Section>
          <SettingsLayout.Section id="duplicate" wide>
            <ProjectDuplicate projectId={projectId} />
          </SettingsLayout.Section>
          <SettingsLayout.Section id="danger-zone" wide>
            <ProjectDangerZone projectId={projectId} />
          </SettingsLayout.Section>
        </SettingsLayout.Content>
      </SettingsLayout>
    </div>
  );
}
