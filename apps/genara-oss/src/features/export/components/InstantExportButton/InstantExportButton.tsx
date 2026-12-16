"use client";

import { useState } from "react";
import { Loader2, Zap } from "lucide-react";
import { Tooltip } from "@/components/ui";
import { useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { instantExportProject } from "../../instant";
import styles from "./InstantExportButton.module.scss";

export interface InstantExportButtonProps {
  projectId: string;
  onStart?: () => void;
  className?: string;
}

// Dev only: the instant route exists only in a development backend (code-generator-service export.module.ts).
export default function InstantExportButton(props: InstantExportButtonProps) {
  if (process.env.NODE_ENV !== "development") return null;
  return <DevInstantExportButton {...props} />;
}

// Split so the hook never sits in front of the gate's early return.
function DevInstantExportButton({
  projectId,
  onStart,
  className = "secondary-button medium-button",
}: InstantExportButtonProps) {
  const t = useT("export");
  const [loading, setLoading] = useState(false);

  const run = async () => {
    setLoading(true);
    onStart?.();
    const outcome = await instantExportProject(projectId);
    setLoading(false);
    if (outcome.error !== null) return toast.error(outcome.error);
    toast.success(t("instant.done", { count: outcome.fileCount }), { detail: outcome.outputDir });
  };

  return (
    <Tooltip>
      <Tooltip.Trigger>
        <button type="button" className={className} onClick={() => void run()} disabled={loading}>
          {loading ? <Loader2 size={16} className={styles.spinner} aria-hidden /> : <Zap size={16} aria-hidden />}
          {t("instant.label")}
        </button>
      </Tooltip.Trigger>
      <Tooltip.Content>{t("instant.hint")}</Tooltip.Content>
    </Tooltip>
  );
}
