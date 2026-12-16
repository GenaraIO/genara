"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import { ErrorState } from "@/components/ui";
import { useErrorText, useT } from "@/i18n";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  const t = useT("common");
  const errorText = useErrorText();
  // global-error.tsx only fires when the root layout crashes, so this is where it is logged.
  useEffect(() => {
    console.error("[app] render error:", error);
    console.error(error);
  }, [error]);

  return (
    <ErrorState
      icon={<AlertTriangle size={22} />}
      tone="danger"
      title={errorText("ERR_CLIENT_APP_CRASHED_TITLE")}
      description={errorText("ERR_CLIENT_APP_CRASHED")}>
      <button type="button" className="button-default medium-button" onClick={reset}>
        {t("action.retry")}
      </button>
    </ErrorState>
  );
}
