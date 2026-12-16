"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import OverviewCard from "./OverviewCard";
import { useT } from "@/i18n";
import styles from "./ProjectOverview.module.scss";

type Step = { label: string; hint: string; done: boolean } & (
  | { href: string; onClick?: never }
  | { onClick: () => void; href?: never }
);

function StepRow({ step, index }: { step: Step; index: number }) {
  const content = (
    <>
      <span className={step.done ? styles.stepMarkDone : styles.stepMark} aria-hidden>
        {step.done ? <Check size={11} /> : index + 1}
      </span>
      <span className={`${styles.stepLabel} ${step.done ? styles.stepLabelDone : ""}`}>{step.label}</span>
      <span className={styles.stepHint}>{step.done ? "done" : step.hint}</span>
    </>
  );
  if (step.done) return <div className={styles.step}>{content}</div>;
  if (step.href) {
    return (
      <Link href={step.href} className={`${styles.step} ${styles.stepLink}`}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" className={`${styles.step} ${styles.stepLink}`} onClick={step.onClick}>
      {content}
    </button>
  );
}

export default function GetStartedCard({
  projectRef,
  serviceCount,
  dataTypeCount,
  onCreateService,
}: {
  projectRef: ProjectRef;
  serviceCount: number;
  dataTypeCount: number;
  onCreateService: () => void;
}) {
  const t = useT("overview");
  const steps: Step[] = [
    { label: t("start.project"), hint: "", done: true, href: ROUTES.projectSettings(projectRef) },
    { label: t("start.service"), hint: t("start.serviceHint"), done: serviceCount > 0, onClick: onCreateService },
    {
      label: t("start.dataType"),
      hint: t("start.dataTypeHint"),
      done: dataTypeCount > 0,
      href: ROUTES.projectDataTypes(projectRef),
    },
  ];
  const done = steps.filter((step) => step.done).length;

  return (
    <OverviewCard label={t("start.title")}>
      <OverviewCard.Header title={t("start.title")} count={t("start.count", { done, total: steps.length })} />
      {steps.map((step, index) => (
        <StepRow key={step.label} step={step} index={index} />
      ))}
    </OverviewCard>
  );
}
