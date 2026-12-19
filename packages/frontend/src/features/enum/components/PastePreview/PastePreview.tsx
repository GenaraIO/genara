"use client";

import { X } from "lucide-react";
import { useT } from "@/i18n";
import type { EnumKind } from "@core/schemas/enum";
import type { PastedMember } from "../../paste";
import styles from "./PastePreview.module.scss";

type Props = {
  kind: EnumKind;
  members: PastedMember[];
  onLeaveOut: (value: string) => void;
};

/** The cleaned-up values of a paste, each with its label, before they are added. */
export default function PastePreview({ kind, members, onLeaveOut }: Props) {
  const t = useT("enum");
  return (
    <div className={styles.preview}>
      <div className={styles.head}>
        <span className={styles.count}>{t("create.ready", { count: members.length })}</span>
        <span className={styles.cleaned}>
          {t(kind === "number" ? "create.cleanedNumber" : "create.cleanedText")}
        </span>
      </div>
      {members.length === 0 ? (
        <p className={styles.empty}>{t("create.empty")}</p>
      ) : (
        <ul className={styles.rows}>
          {members.map((member) => (
            <li key={member.value} className={styles.row}>
              <span className={styles.value} title={member.value}>
                {member.value}
              </span>
              <span className={styles.label} title={member.name}>
                {member.name}
              </span>
              <button
                type="button"
                className={styles.remove}
                aria-label={t("create.leaveOut", { value: member.value })}
                onClick={() => onLeaveOut(member.value)}>
                <X size={13} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
