"use client";

import { useMemo, useState } from "react";
import { Select } from "@/components/ui";
import { useT } from "@/i18n";
import { groupEndpoints, matchesEndpoint, type EndpointRow } from "../../model";
import { GroupChevron, MethodBadge, MethodFilters, useCollapsedGroups, type MethodFilter } from "../shared";
import type { ServiceActions } from "../shared";
import styles from "./ViewAllModal.module.scss";
import shared from "../shared/shared.module.scss";

const ALL_SECTIONS = "ALL";

type Props = { rows: EndpointRow[]; query: string; actions: ServiceActions };

function SectionSelect({
  sections,
  value,
  onChange,
}: {
  sections: { name: string; rows: EndpointRow[] }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useT("serviceDetail");
  return (
    <Select.Input
      ariaLabel={t("list.section")}
      className={styles.sectionSelect}
      value={value}
      onValueChange={onChange}
      options={[
        { value: ALL_SECTIONS, label: t("list.allSections", { count: sections.length }) },
        ...sections.map((group) => ({ value: group.name, label: group.name, hint: String(group.rows.length) })),
      ]}
    />
  );
}

function EndpointRowButton({ row, onOpen }: { row: EndpointRow; onOpen: () => void }) {
  const t = useT("serviceDetail");
  return (
    <button type="button" className={`${styles.modalRow} ${styles.modalEndpointGrid}`} title={row.endpoint.path} onClick={onOpen}>
      <MethodBadge method={row.endpoint.method} />
      <span className={shared.cellStack}>
        <span className={shared.pathText}>{row.endpoint.path}</span>
        <span className={row.described ? shared.pathDescription : shared.pathDescriptionMissing}>
          {row.described ? row.endpoint.description : t("list.noDescription")}
        </span>
      </span>
      <span className={`${shared.cellMonoMuted} ${shared.alignRight}`}>{row.io}</span>
    </button>
  );
}

export default function EndpointList({ rows, query, actions }: Props) {
  const t = useT("serviceDetail");
  const [method, setMethod] = useState<MethodFilter>("ALL");
  const [section, setSection] = useState(ALL_SECTIONS);
  const sections = useMemo(() => groupEndpoints(rows), [rows]);
  const groupsUi = useCollapsedGroups(sections.map((group) => group.name));

  const filtered = rows.filter(
    (row) =>
      (method === "ALL" || row.endpoint.method === method) &&
      (section === ALL_SECTIONS || row.group === section) &&
      matchesEndpoint(row, query),
  );

  return (
    <>
      <div className={styles.modalToolbar}>
        <MethodFilters rows={rows} value={method} onChange={setMethod} />
        {sections.length > 1 && <SectionSelect sections={sections} value={section} onChange={setSection} />}
        <span className={shared.toolbarCount}>
          {t("list.of", { shown: filtered.length, total: rows.length })}
        </span>
        <button type="button" className={shared.linkButton} onClick={groupsUi.toggleAll}>
          {groupsUi.toggleAllLabel}
        </button>
      </div>
      <div className={styles.modalList}>
        {groupEndpoints(filtered).map((group) => {
          const open = groupsUi.isOpen(group.name);
          return (
            <div key={group.name}>
              <button
                type="button"
                className={`${shared.groupHeader} ${styles.modalGroupHeader}`}
                aria-expanded={open}
                onClick={() => groupsUi.toggle(group.name)}>
                <GroupChevron open={open} />
                <span className={shared.groupName}>{group.name}</span>
                <span className={shared.groupCount}>{group.rows.length}</span>
              </button>
              {open &&
                group.rows.map((row) => (
                  <EndpointRowButton key={row.endpoint.id} row={row} onOpen={() => actions.openEndpoint(row.endpoint)} />
                ))}
            </div>
          );
        })}
        {filtered.length === 0 && <div className={shared.tableEmpty}>{t("list.noEndpoint")}</div>}
      </div>
    </>
  );
}
