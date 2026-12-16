"use client";

import Link from "next/link";
import { FolderX } from "lucide-react";
import { ErrorState } from "@/components/ui";
import { useErrorText, useT } from "@/i18n";
import { ROUTES } from "@/utils/routes";

export default function ProjectUnavailable() {
  const t = useT("project");
  const errorText = useErrorText();
  return (
    <ErrorState
      icon={<FolderX size={22} />}
      title={errorText("ERR_CLIENT_PROJECT_UNAVAILABLE_TITLE")}
      description={errorText("ERR_CLIENT_PROJECT_UNAVAILABLE")}>
      <Link href={ROUTES.projects} className="cta-button medium-button">
        {t("backToProjects")}
      </Link>
    </ErrorState>
  );
}
