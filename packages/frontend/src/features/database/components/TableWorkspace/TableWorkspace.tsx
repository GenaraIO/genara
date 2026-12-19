"use client";

import { useState } from "react";
import { Lightbulb, Plus, Search } from "lucide-react";
import { Textbox, Tooltip } from "@/components/ui";
import { useDataTypes } from "@/features/data-type";
import { useEnums } from "@/features/enum";
import { FromDataTypesModal, TableEditor, useTableHintCounts, useTables, type TableResponse } from "@/features/table";
import { errorText, useT } from "@/i18n";
import type { EnumResponse } from "@core/schemas/enum";
import type { ResourceResponse } from "@core/schemas/resource";
import type { ProjectRef } from "@/utils/routes";
import { groupByPrefix } from "../../model";
import EmptyDatabase from "../EmptyDatabase/EmptyDatabase";
import styles from "./TableWorkspace.module.scss";

const NO_ENUMS: EnumResponse[] = [];
type Props = { projectId: string; projectRef: ProjectRef; database: ResourceResponse; databases: { id: string; name: string }[] };
// A new table is its own editor from the first keystroke, keyed by a fresh id.
type Selection = { kind: "table"; id: string } | { kind: "new"; draftId: string } | null;

export default function TableWorkspace({ projectId, projectRef, database, databases }: Props) {
  const t = useT("database");
  const databaseId = database.id;
  const tablesQuery = useTables(projectId);
  const { data: dataTypes = [] } = useDataTypes(projectId);
  const { data: enums = NO_ENUMS } = useEnums(projectId);
  const [chosen, setChosen] = useState<Selection>(null);
  const [pickingTypes, setPickingTypes] = useState(false);
  const [query, setQuery] = useState("");

  const tables = tablesQuery.data ?? [];
  const hints = useTableHintCounts(projectId).data ?? new Map<string, number>();
  const ownAll = tables.filter((table) => table.databaseId === databaseId).sort((a, b) => a.name.localeCompare(b.name));
  const own = ownAll.filter((table) => table.name.includes(query.trim().toLowerCase()));
  // Nothing picked yet opens the first table: an empty pane next to a full list only asks for a click.
  const selection: Selection = chosen ?? (ownAll[0] ? { kind: "table", id: ownAll[0].id } : null);
  const selectedTable = selection?.kind === "table" ? tables.find((table) => table.id === selection.id) : undefined;
  const startNew = () => setChosen({ kind: "new", draftId: crypto.randomUUID() });
  const draftId = selection?.kind === "table" ? selection.id : selection?.draftId;

  if (tablesQuery.isError) return <p className={styles.loadError}>{errorText("ERR_CLIENT_TABLE_LOAD_FAILED")}</p>;
  if (tablesQuery.isLoading) return null;

  const modal = pickingTypes && (
    <FromDataTypesModal
      projectId={projectId}
      databaseId={databaseId}
      tables={tables}
      databases={databases}
      dataTypes={dataTypes}
      enums={enums}
      onCancel={() => setPickingTypes(false)}
      onCreated={(created) => {
        setPickingTypes(false);
        setChosen({ kind: "table", id: created[0]!.id });
      }}
    />
  );

  if (ownAll.length === 0 && selection === null) {
    return (
      <>
        {modal}
        <EmptyDatabase
          projectId={projectId}
          projectRef={projectRef}
          database={database}
          tables={tables}
          dataTypes={dataTypes}
          enums={enums}
          onBlank={startNew}
          onPickType={() => setPickingTypes(true)}
          onCreated={(table) => setChosen({ kind: "table", id: table.id })}
        />
      </>
    );
  }

  return (
    <div className={styles.layout}>
      {modal}
      <aside className={styles.sidebar} aria-label={t("ws.tables")}>
        <Textbox.Root>
          <Textbox.InputWrapper className="input-secondary">
            <Search size={13} aria-hidden="true" />
            <Textbox.Input
              aria-label={t("ws.searchTables")}
              placeholder={
                ownAll.length > 1
                  ? t("ws.searchTablesCount", { count: ownAll.length })
                  : t("ws.searchTables")
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </Textbox.InputWrapper>
        </Textbox.Root>
        <nav aria-label={t("ws.tablesOf")} className={styles.rail}>
          {groupByPrefix(own).map((group) => (
            <div key={group.prefix ?? ""} className={styles.group}>
              {group.prefix && (
                <p className={styles.groupLabel}>
                  <span>{group.prefix}_*</span>
                  <span>{group.tables.length}</span>
                </p>
              )}
              {group.tables.map((table) => (
                <TableLink
                  key={table.id}
                  table={table}
                  nested={Boolean(group.prefix)}
                  active={selection?.kind === "table" && selection.id === table.id}
                  hints={hints.get(table.id) ?? 0}
                  onOpen={() => setChosen({ kind: "table", id: table.id })}
                />
              ))}
            </div>
          ))}
          {own.length === 0 && (
            <p className={styles.hint}>{query ? t("ws.noTableMatch") : t("ws.noTables")}</p>
          )}
        </nav>
        <div className={styles.sidebarActions}>
          <button type="button" className="secondary-button small-button" onClick={() => startNew()}>
            <Plus size={12} strokeWidth={2.2} />
            {t("ws.newTable")}
          </button>
          <button type="button" className="secondary-button small-button" onClick={() => setPickingTypes(true)}>
            {t("ws.fromTypes")}
          </button>
        </div>
      </aside>
      <section className={styles.main}>
        {selection && (
          <TableEditor
            key={draftId}
            draftId={draftId!}
            projectId={projectId}
            databaseId={databaseId}
            table={selectedTable}
            tables={tables}
            databases={databases}
            enums={enums}
            onSaved={(saved: TableResponse) => setChosen({ kind: "table", id: saved.id })}
            onDeleted={() => setChosen(null)}
          />
        )}
      </section>
    </div>
  );
}

function TableLink({
  table,
  nested,
  active,
  hints,
  onOpen,
}: {
  table: TableResponse;
  nested: boolean;
  active: boolean;
  hints: number;
  onOpen: () => void;
}) {
  const t = useT("database");
  const description = table.description?.trim();
  const link = (
    <button
      type="button"
      className={`${active ? styles.tableLinkActive : styles.tableLink} ${nested ? styles.nested : ""}`}
      onClick={onOpen}
      aria-current={active || undefined}>
      <span className={styles.tableName} title={table.name}>
        {table.name}
      </span>
      {hints > 0 && (
        <span className={styles.hintBadge} title={t("list.hints", { count: hints })}>
          <Lightbulb size={11} strokeWidth={2} aria-hidden="true" />
          {hints}
        </span>
      )}
      <span className={styles.tableCount}>{table.columns.length}</span>
    </button>
  );
  if (!description) return link;
  return (
    <div className={styles.describedLink}>
      <Tooltip>
        <Tooltip.Trigger>{link}</Tooltip.Trigger>
        <Tooltip.Content>{description}</Tooltip.Content>
      </Tooltip>
    </div>
  );
}
