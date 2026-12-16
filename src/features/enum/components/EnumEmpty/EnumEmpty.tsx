"use client";

import type { ReactNode } from "react";
import { ArrowRight, Cylinder, ListChecks, Plus, Globe } from "lucide-react";
import { useT, type Translate } from "@/i18n";
import { formatCandidatePaths, type EnumCandidate } from "../../database";
import styles from "./EnumEmpty.module.scss";

type Props = {
  candidates: EnumCandidate[];
  onImport: () => void;
  onCreate: () => void;
  onStandard: () => void;
};

type ChoiceProps = {
  icon: ReactNode;
  title: string;
  text: string;
  action?: string;
  onClick: () => void;
};

function Choice({ icon, title, text, action, onClick }: ChoiceProps) {
  return (
    <button type="button" className={styles.choice} disabled={!action} onClick={onClick}>
      <span className={styles.choiceIcon}>{icon}</span>
      <span className={styles.choiceTitle}>{title}</span>
      <span className={styles.choiceText}>{text}</span>
      {action && (
        <span className={styles.choiceAction}>
          {action}
          <ArrowRight size={13} aria-hidden />
        </span>
      )}
    </button>
  );
}

function describeDatabaseChoice(candidates: EnumCandidate[], t: Translate<"enum">) {
  const suggested = candidates.filter((candidate) => candidate.suggested);
  if (suggested.length > 0)
    return t("empty.dbText", { count: suggested.length, columns: formatCandidatePaths(suggested) });
  return candidates.length > 0
    ? t("empty.dbOther", { count: candidates.length })
    : t("empty.dbNone");
}

/** The first visit: what an enum is, and the three ways to start one. */
export default function EnumEmpty({ candidates, onImport, onCreate, onStandard }: Props) {
  const t = useT("enum");
  const suggested = candidates.filter((candidate) => candidate.suggested);
  return (
    <div className={styles.empty}>
      <span className={styles.mark}>
        <ListChecks size={22} aria-hidden />
      </span>
      <h2 className={styles.title}>{t("empty.title")}</h2>
      <p className={styles.text}>{t("empty.text")}</p>
      <div className={styles.choices}>
        <Choice
          icon={<Cylinder size={15} />}
          title={t("empty.dbTitle")}
          text={describeDatabaseChoice(candidates, t)}
          {...(candidates.length > 0
            ? {
                action:
                  suggested.length > 0
                    ? t("empty.dbAction", { count: suggested.length })
                    : t("empty.dbChoose"),
              }
            : {})}
          onClick={onImport}
        />
        <Choice
          icon={<Plus size={15} />}
          title={t("empty.newTitle")}
          text={t("empty.newText")}
          action={t("empty.newAction")}
          onClick={onCreate}
        />
        <Choice
          icon={<Globe size={15} />}
          title={t("empty.standardTitle")}
          text={t("empty.standardText")}
          action={t("empty.standardAction")}
          onClick={onStandard}
        />
      </div>
    </div>
  );
}
