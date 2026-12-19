"use client";

import { useState } from "react";
import { ArrowLeftRight, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import type { ServiceResponse } from "@/features/service";
import { useT } from "@/i18n";
import { useAppRouter, type ProjectRef } from "@/utils/routes";
import ServiceSwitcher from "../ServiceSwitcher/ServiceSwitcher";
import styles from "./ServiceHeader.module.scss";

type Props = { projectId: string; projectRef: ProjectRef; service: ServiceResponse; services: ServiceResponse[] };

// Falls back to the current service alone while the list is loading or failed.
function neighbours(service: ServiceResponse, all: ServiceResponse[]) {
  const services = all.some((entry) => entry.id === service.id) ? all : [service];
  const position = services.findIndex((entry) => entry.id === service.id);
  const at = (offset: number) => services[(position + offset + services.length) % services.length]!;
  return { services, position, previous: at(-1), next: at(1), hasSiblings: services.length > 1 };
}

function StepButton({
  direction,
  target,
  enabled,
  onClick,
}: {
  direction: "Previous" | "Next";
  target: ServiceResponse;
  enabled: boolean;
  onClick: () => void;
}) {
  const t = useT("serviceDetail");
  const previous = direction === "Previous";
  const Icon = previous ? ChevronLeft : ChevronRight;
  const label = enabled
    ? t(previous ? "pager.previousTo" : "pager.nextTo", { name: target.name })
    : t(previous ? "pager.previous" : "pager.next");
  return (
    <button
      type="button"
      className={styles.pagerStep}
      disabled={!enabled}
      aria-label={label}
      title={enabled ? target.name : t("pager.only")}
      onClick={onClick}>
      <Icon size={14} />
    </button>
  );
}

export default function ServicePager({ projectId, projectRef, service, services: all }: Props) {
  const t = useT("serviceDetail");
  const router = useAppRouter();
  const [open, setOpen] = useState(false);
  const { services, position, previous, next, hasSiblings } = neighbours(service, all);
  const go = (target: ServiceResponse) => router.toProjectService(projectRef, target.id);

  return (
    <nav className={styles.pager} aria-label={t("pager.switch")}>
      <StepButton direction="Previous" target={previous} enabled={hasSiblings} onClick={() => go(previous)} />
      <span className={styles.pagerAnchor}>
        <button
          type="button"
          className={`${styles.pagerCurrent} ${open ? styles.pagerCurrentOpen : ""}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}>
          <ArrowLeftRight size={12} />
          {t("pager.switch")}
          <span className={styles.pagerPosition}>
            {position + 1}/{services.length}
          </span>
          <ChevronDown size={11} strokeWidth={2.2} />
        </button>
        {open && (
          <ServiceSwitcher
            projectId={projectId}
            projectRef={projectRef}
            currentId={service.id}
            services={services}
            onClose={() => setOpen(false)}
          />
        )}
      </span>
      <StepButton direction="Next" target={next} enabled={hasSiblings} onClick={() => go(next)} />
    </nav>
  );
}
