"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { Modal } from "@/components/ui";
import { useT, type MessageKey } from "@/i18n";
import type { ServiceView } from "../../useServiceView";
import type { ServiceActions, ServiceTab, ViewAllKind } from "../shared";
import ConnectionList from "./ConnectionList";
import EndpointList from "./EndpointList";
import EventList from "./EventList";
import TypeList from "./TypeList";
import { countMatches } from "./search";
import styles from "./ViewAllModal.module.scss";
import shared from "../shared/shared.module.scss";

type Props = { kind: ViewAllKind; view: ServiceView; actions: ServiceActions; onClose: () => void };

type Config = { title: MessageKey<"serviceDetail">; placeholder: MessageKey<"serviceDetail">; tab: ServiceTab | null };

const CONFIG: Record<ViewAllKind, Config> = {
  endpoints: { title: "tabs.endpoints", placeholder: "modal.searchEndpoints", tab: "endpoints" },
  types: { title: "tabs.types", placeholder: "modal.searchTypes", tab: "types" },
  events: { title: "tabs.events", placeholder: "modal.searchEvents", tab: "events" },
  deps: { title: "modal.connections", placeholder: "modal.searchServices", tab: null },
};

function List({ kind, view, query, actions }: { kind: ViewAllKind; view: ServiceView; query: string; actions: ServiceActions }) {
  switch (kind) {
    case "endpoints":
      return <EndpointList rows={view.endpoints} query={query} actions={actions} />;
    case "types":
      return <TypeList rows={view.types} query={query} actions={actions} />;
    case "events":
      return <EventList rows={view.events} query={query} actions={actions} />;
    case "deps":
      return <ConnectionList uses={view.uses} usedBy={view.usedBy} databases={view.databases} query={query} actions={actions} />;
  }
}

export default function ViewAllModal({ kind, view, actions, onClose }: Props) {
  const t = useT("serviceDetail");
  const [query, setQuery] = useState("");
  const config = CONFIG[kind];
  const title = t(config.title);
  const placeholder = t(config.placeholder);
  const { tab } = config;
  const { shown, total } = countMatches(kind, view, query);

  return (
    <Modal open onOpenChange={(next) => !next && onClose()}>
      <Modal.Content className={styles.modal}>
        <div className={styles.modalHeader}>
          <span className={styles.modalHeading}>
            <span className={styles.modalTitleRow}>
              <span className={styles.modalTitle}>{title}</span>
              <span className={shared.cardCount}>{query.trim() ? t("list.of", { shown, total }) : total}</span>
            </span>
            <span className={styles.modalSubtitle} title={view.service.name}>
              {t("modal.inService", { name: view.service.name })}
            </span>
          </span>
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className={`${shared.searchInput} ${styles.modalSearch}`}
          />
          <button type="button" className={styles.modalClose} onClick={onClose} aria-label={t("modal.close")}>
            <X size={16} />
          </button>
        </div>

        <List kind={kind} view={view} query={query} actions={actions} />

        <div className={styles.modalFooter}>
          <span className={shared.cellMuted}>{t("modal.hint")}</span>
          {tab && (
            <button type="button" className={`${shared.linkButton} ${shared.pushRight}`} onClick={() => actions.goTab(tab)}>
              {t("modal.openTab", { title })}
            </button>
          )}
        </div>
      </Modal.Content>
    </Modal>
  );
}
