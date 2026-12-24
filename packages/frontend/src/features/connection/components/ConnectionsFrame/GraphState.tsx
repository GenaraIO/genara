"use client";

import { errorText, useT } from "@/i18n";
import styles from "./ConnectionsFrame.module.scss";

/** What a connection page shows until its data is there, or when it did not come. */
export default function GraphState({ isError }: { isError: boolean }) {
  const t = useT("connection");
  return (
    <p className={styles.state} role={isError ? "alert" : "status"}>
      {isError ? errorText("ERR_CLIENT_CONNECTIONS_LOAD_FAILED") : t("loading")}
    </p>
  );
}
