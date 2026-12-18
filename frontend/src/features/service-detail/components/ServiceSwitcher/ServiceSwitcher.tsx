"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useProjectEndpoints } from "@/features/endpoint";
import { ServiceModal, type ServiceResponse } from "@/features/service";
import { useT } from "@/i18n";
import { ROUTES, useAppRouter, type ProjectRef } from "@/utils/routes";
import styles from "./ServiceSwitcher.module.scss";
import shared from "../shared/shared.module.scss";

type Props = {
  projectId: string;
  projectRef: ProjectRef;
  currentId: string;
  services: ServiceResponse[];
  onClose: () => void;
};

export default function ServiceSwitcher({ projectId, projectRef, currentId, services, onClose }: Props) {
  const t = useT("serviceDetail");
  const router = useAppRouter();
  const panel = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const serviceIds = useMemo(() => services.map((service) => service.id), [services]);
  const { endpointsByService } = useProjectEndpoints(projectId, serviceIds);

  useEffect(() => {
    if (creating) return;
    const onPointerDown = (event: MouseEvent) => {
      const anchor = panel.current?.parentElement;
      if (anchor && !anchor.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [creating, onClose]);

  const needle = query.trim().toLowerCase();
  const matches = services.filter(
    (service) =>
      !needle ||
      service.name.toLowerCase().includes(needle) ||
      (service.baseUrl ?? "").toLowerCase().includes(needle),
  );

  const open = (serviceId: string) => {
    onClose();
    if (serviceId !== currentId) router.toProjectService(projectRef, serviceId);
  };

  return (
    <div ref={panel} className={styles.switcher} role="dialog" aria-label={t("pager.switch")}>
      {creating && (
        <ServiceModal
          projectId={projectId}
          onCreated={(service) => open(service.id)}
          onClose={() => setCreating(false)}
        />
      )}
      <div className={styles.switcherSearch}>
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && matches[0]) open(matches[0].id);
          }}
          placeholder={t("switcher.search")}
          className={`${shared.searchInput} ${styles.switcherInput}`}
          aria-label={t("switcher.search")}
        />
      </div>
      <div className={styles.sectionLabel}>
        <span>{t("switcher.services")}</span>
        <span>{t("list.of", { shown: matches.length, total: services.length })}</span>
      </div>
      <ul className={styles.switcherList}>
        {matches.map((service) => {
          const current = service.id === currentId;
          return (
            <li key={service.id}>
              <button
                type="button"
                className={`${styles.switcherItem} ${current ? styles.switcherItemCurrent : ""}`}
                aria-current={current ? "page" : undefined}
                onClick={() => open(service.id)}>
                <span className={styles.switcherCheck}>{current ? "✓" : ""}</span>
                <span className={styles.switcherText}>
                  <span className={styles.switcherName}>{service.name}</span>
                  {service.baseUrl && <span className={styles.switcherBase}>{service.baseUrl}</span>}
                </span>
                <span className={styles.switcherCount}>{endpointsByService[service.id]?.length ?? ""}</span>
              </button>
            </li>
          );
        })}
        {matches.length === 0 && <li className={styles.switcherEmpty}>{t("switcher.noMatch", { query })}</li>}
        {services.length === 1 && !needle && (
          <li className={styles.switcherEmpty}>{t("switcher.only")}</li>
        )}
      </ul>
      <div className={styles.switcherFooter}>
        <Link href={ROUTES.projectServices(projectRef)} className={shared.link} onClick={onClose}>
          {t("switcher.all")}
        </Link>
        <button type="button" className={shared.linkButton} onClick={() => setCreating(true)}>
          {t("switcher.new")}
        </button>
      </div>
    </div>
  );
}
