"use client";

import Link from "next/link";
import { Braces, Cylinder, FileJson } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import type { EnumUse } from "../../model";
import styles from "./UsedByPanel.module.scss";

type Props = { uses: EnumUse[]; projectRef: ProjectRef };

type GroupTitle = "usedBy.dataTypes" | "usedBy.tables" | "usedBy.collections";

const GROUPS: { kind: EnumUse["kind"]; title: GroupTitle; icon: ReactNode }[] = [
  { kind: "field", title: "usedBy.dataTypes", icon: <Braces size={14} /> },
  { kind: "column", title: "usedBy.tables", icon: <Cylinder size={14} /> },
  { kind: "collectionField", title: "usedBy.collections", icon: <FileJson size={14} /> },
];

const buildHref = (use: EnumUse, ref: ProjectRef): string | undefined => {
  if (use.ownerId) return ROUTES.projectDataTypeDetail(ref, use.ownerId);
  if (use.databaseId) return ROUTES.projectDatabase(ref, use.databaseId);
  return undefined;
};

/** Every data type field, table column and collection field that uses the enum, each one click away. */
export default function UsedByPanel({ uses, projectRef }: Props) {
  const t = useT("enum");
  return (
    <section className={styles.panel} aria-label={t("usedBy.title")}>
      {uses.length === 0 && <p className={styles.none}>{t("usedBy.none")}</p>}
      {GROUPS.map((group) => {
        const items = uses.filter((use) => use.kind === group.kind);
        if (items.length === 0) return null;
        return (
          <div key={group.kind} className={styles.group}>
            <h4 className={styles.groupTitle}>{t(group.title)}</h4>
            {items.map((use) => {
              const href = buildHref(use, projectRef);
              return (
                <div key={`${use.owner}.${use.name}`} className={styles.item}>
                  <span className={styles.icon}>{group.icon}</span>
                  <span className={styles.text}>
                    <span className={styles.path}>
                      {use.owner}.{use.name}
                    </span>
                    <span className={styles.kind}>{t(`usedBy.${use.kind}`)}</span>
                  </span>
                  {href && (
                    <Link className={styles.open} href={href}>
                      {t("usedBy.open")}
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}
