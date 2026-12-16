"use client";

import { useState } from "react";
import { Textbox } from "@/components/ui";
import { useT } from "@/i18n";
import type { ServiceGroup } from "../../model";
import styles from "../CallerList/CallerList.module.scss";

interface ReceiverListProps {
  receivers: ServiceGroup[];
  selectedId: string;
  onSelect: (serviceId: string) => void;
}

export default function ReceiverList({ receivers, selectedId, onSelect }: ReceiverListProps) {
  const t = useT("access");
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = receivers.filter((receiver) => receiver.serviceName.toLowerCase().includes(needle));

  return (
    <nav className={styles.list} aria-label={t("receiverList.label")}>
      <div className={styles.head}>
        <span className={styles.eyebrow}>{t("receiverList.count", { count: receivers.length })}</span>
        <Textbox.InputWrapper>
          <Textbox.Input
            value={query}
            maxLength={200}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("receiverList.find")}
            aria-label={t("receiverList.find")}
          />
        </Textbox.InputWrapper>
      </div>

      <ul className={styles.items}>
        {shown.map((receiver) => {
          const active = receiver.serviceId === selectedId;
          return (
            <li key={receiver.serviceId}>
              <button
                type="button"
                className={`${styles.item} ${active ? styles.itemActive : ""}`}
                aria-current={active ? "true" : undefined}
                title={receiver.serviceName}
                onClick={() => onSelect(receiver.serviceId)}>
                <span className={styles.nameRow}>
                  <span className={styles.name}>{receiver.serviceName}</span>
                </span>
                <span className={styles.sub}>{t("scale.endpoints", { count: receiver.endpoints.length })}</span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className={styles.empty}>{t("receiverList.noMatch")}</li>}
      </ul>
    </nav>
  );
}
