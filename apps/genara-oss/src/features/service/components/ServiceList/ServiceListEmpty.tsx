"use client";

import { Layers, Plus, Search } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./ServiceList.module.scss";

type ServiceListEmptyProps =
  | { kind: "empty"; onCreate: () => void }
  | { kind: "noMatch"; onClear: () => void };

export default function ServiceListEmpty(props: ServiceListEmptyProps) {
  const t = useT("pages");
  const isEmpty = props.kind === "empty";
  return (
    <div className={styles.emptyState}>
      <span className={styles.emptyIcon} aria-hidden>
        {isEmpty ? <Layers size={22} /> : <Search size={22} />}
      </span>
      <h2 className={styles.emptyTitle}>{isEmpty ? t("services.emptyTitle") : t("services.noMatchTitle")}</h2>
      <p className={styles.emptyText}>{isEmpty ? t("services.emptyText") : t("services.noMatchText")}</p>
      {props.kind === "empty" ? (
        <button type="button" className="cta-button medium-button" onClick={props.onCreate}>
          <Plus size={16} aria-hidden />
          {t("services.create")}
        </button>
      ) : (
        <button type="button" className="secondary-button medium-button" onClick={props.onClear}>
          {t("services.clearFilters")}
        </button>
      )}
    </div>
  );
}
