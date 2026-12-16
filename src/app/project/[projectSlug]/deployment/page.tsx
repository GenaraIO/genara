"use client";

import PagePlaceholder from "@/components/ui/PagePlaceholder/PagePlaceholder";
import { useT } from "@/i18n";

export default function DeploymentPage() {
  const t = useT("pages");
  return <PagePlaceholder title={t("deployment.title")} />;
}
