"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import "./globals.scss";
import "../styles/dark-theme.scss";
import "../styles/light-theme.scss";
import "../styles/button-styles.scss";
import styles from "./error.module.scss";
import { errorText, getActiveLocale, translate } from "@/i18n";

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

// Replaces the root layout, so the theme stylesheets have to be imported here again.
export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    console.error("[app] fatal error:", error);
    console.error(error);
  }, [error]);

  return (
    // Outside the root layout and its provider: the language is the one the page last rendered in.
    <html lang={getActiveLocale()}>
      <body data-theme="dark">
        <div className={styles.container}>
          <div className={styles.icon}>
            <AlertTriangle size={22} />
          </div>
          <h1 className={styles.title}>{errorText("ERR_CLIENT_APP_CRASHED_TITLE")}</h1>
          <p className={styles.description}>{errorText("ERR_CLIENT_APP_CRASHED")}</p>
          <button type="button" className="button-default medium-button" onClick={reset}>
            {translate("common", "action.retry")}
          </button>
        </div>
      </body>
    </html>
  );
}
