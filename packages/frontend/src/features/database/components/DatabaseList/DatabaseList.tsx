"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, Lightbulb, MoreHorizontal, Plus, Settings, Table2, Users } from "lucide-react";
import { ContextMenu, Textbox } from "@/components/ui";
import { PageHeader } from "@/components/layout";
import { useCollections } from "@/features/collection";
import { EngineIcon, usePlugins, type Plugin } from "@/features/plugin";
import { useServices } from "@/features/service";
import { databaseRows, matchesSearch, useTableHintCounts, useTables, type DatabaseRow } from "@/features/table";
import { errorText, useT } from "@/i18n";
import { formatTimeAgo } from "@/utils/dateTime/time-formater";
import type { DatabaseKind } from "@core/schemas/resource";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { kindInfo, kindOf } from "../../kinds";
import { findEngine } from "../../engines";
import { useResources } from "../../hooks";
import KindMark from "../KindMark/KindMark";
import DatabaseWizard from "../DatabaseWizard/DatabaseWizard";
import styles from "./DatabaseList.module.scss";

type Props = { projectId: string; projectRef: ProjectRef };

const levelKey = (level: "read" | "readwrite") => (level === "readwrite" ? "list.write" : "list.read");

export default function DatabaseList({ projectId, projectRef }: Props) {
  const t = useT("database");
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const resources = useResources(projectId, "databases");
  const tables = useTables(projectId);
  const services = useServices(projectId);
  const plugins = usePlugins(projectId);
  const hasDocumentDatabase = (resources.data ?? []).some((resource) => kindOf(resource) === "collection");
  const collections = useCollections(hasDocumentDatabase ? projectId : undefined);
  const kinds = new Map((resources.data ?? []).map((resource) => [resource.id, kindOf(resource)]));
  const updatedAtById = new Map((resources.data ?? []).map((resource) => [resource.id, resource.updatedAt]));

  const rows = databaseRows(
    resources.data ?? [],
    [...(tables.data ?? []), ...(collections.data ?? [])],
    (services.data ?? []).map((service) => ({ id: service.id, name: service.name })),
  ).filter((row) => matchesSearch(row, query));
  const counts = useTableHintCounts(projectId).data ?? new Map<string, number>();
  const hintsIn = (databaseId: string) =>
    (tables.data ?? []).filter((table) => table.databaseId === databaseId).reduce((sum, table) => sum + (counts.get(table.id) ?? 0), 0);
  const hrefOf = (name: string, tab?: string) =>
    `${ROUTES.projectDatabase(projectRef, name)}${tab ? `?tab=${tab}` : ""}`;

  return (
    <div className={styles.page}>
      {creating && (
        <DatabaseWizard projectId={projectId} onClose={() => setCreating(false)} onCreated={(created) => router.push(hrefOf(created.name))} />
      )}
      <PageHeader
        title={t("list.databases")}
        count={resources.isLoading ? undefined : (resources.data ?? []).length}
        subtitle={t("list.databasesLede")}
        actions={
          <button
            type="button"
            className="cta-button medium-button"
            onClick={() => setCreating(true)}>
            <Plus size={14} strokeWidth={2.2} />
            {t("list.newDatabase")}
          </button>
        }
      />

      <div className={styles.content}>
        <div className={styles.toolbar}>
          <Textbox.SearchField
            className={styles.search}
            aria-label={t("list.searchDatabases")}
            placeholder={t("list.searchDatabasesPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {resources.isError ? (
          <p className={styles.error}>{errorText("ERR_CLIENT_DATABASE_LOAD_FAILED")}</p>
        ) : rows.length === 0 && !resources.isLoading ? (
          <p className={styles.empty}>
            {query ? t("list.noMatch") : t("list.noDatabase")}
          </p>
        ) : (
          <>
            <div className={styles.table} role="table" aria-label={t("list.databases")}>
              <div className={styles.head} role="row">
                <span role="columnheader">{t("list.database")}</span>
                <span role="columnheader">{t("list.engine")}</span>
                <span role="columnheader">{t("list.tables")}</span>
                <span role="columnheader">{t("list.usedBy")}</span>
                <span role="columnheader">{t("list.updated")}</span>
                <span role="columnheader" aria-label={t("list.actions")} />
              </div>
              {rows.map((row) => {
                const kind = kinds.get(row.id) ?? "relational";
                const hints = hintsIn(row.id);
                const updatedAt = updatedAtById.get(row.id);
                return (
                  <div key={row.id} className={styles.row} role="row" onClick={() => router.push(hrefOf(row.name))}>
                    <div className={styles.main} role="cell">
                      <span className={styles.nameLine}>
                        <span className={styles.nameMark} aria-hidden>
                          <EngineMark id={row.id} kind={kind} plugins={plugins.data ?? []} />
                        </span>
                        <Link className={styles.name} href={hrefOf(row.name)} title={row.name} onClick={(e) => e.stopPropagation()}>
                          {row.name}
                        </Link>
                      </span>
                      <p className={styles.description} title={row.tableNames.join(", ") || undefined}>
                        {row.tableNames.length === 0
                          ? t(kind === "collection" ? "list.noCollectionsYet" : "list.noTablesYet")
                          : row.tableNames.join(", ")}
                      </p>
                    </div>
                    <div className={styles.engine} role="cell">
                      <EngineChip id={row.id} kind={kind} plugins={plugins.data ?? []} />
                    </div>
                    <div className={styles.meta} role="none">
                      <span className={styles.size} role="cell">
                        <span className={styles.count}>
                          <Table2 size={13} aria-hidden />
                          {t(kind === "collection" ? "list.collectionCount" : "list.tableCount", {
                            count: row.tableNames.length,
                          })}
                        </span>
                        {hints > 0 && (
                          <span className={styles.count}>
                            <Lightbulb size={13} aria-hidden />
                            {t("list.hints", { count: hints })}
                          </span>
                        )}
                      </span>
                      <span className={styles.users} role="cell">
                        <UsedBy row={row} />
                      </span>
                    </div>
                    <div className={styles.updated} role="cell">
                      {updatedAt && <span className={styles.time}>{formatTimeAgo(updatedAt)}</span>}
                    </div>
                    <div className={styles.menu} role="cell" onClick={(e) => e.stopPropagation()}>
                      <ContextMenu>
                        <ContextMenu.Trigger trigger="click" align="end">
                          <button type="button" className={styles.menuButton} aria-label={t("list.options", { name: row.name })}>
                            <MoreHorizontal size={16} />
                          </button>
                        </ContextMenu.Trigger>
                        <ContextMenu.Content>
                          <ContextMenu.Item icon={<ExternalLink size={14} />} onClick={() => router.push(hrefOf(row.name))}>
                            {t("list.open")}
                          </ContextMenu.Item>
                          <ContextMenu.Item icon={<Users size={14} />} onClick={() => router.push(hrefOf(row.name, "used-by"))}>
                            {t("list.openUsedBy")}
                          </ContextMenu.Item>
                          <ContextMenu.Item icon={<Settings size={14} />} onClick={() => router.push(hrefOf(row.name, "settings"))}>
                            {t("list.settings")}
                          </ContextMenu.Item>
                        </ContextMenu.Content>
                      </ContextMenu>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className={styles.footnote}>
              {t.rich("list.footnote", {
                write: () => <span className={styles.write}>{t("list.write")}</span>,
                read: () => <span className={styles.read}>{t("list.read")}</span>,
              })}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function EngineMark({ id, kind, plugins }: { id: string; kind: DatabaseKind; plugins: Plugin[] }) {
  const engine = findEngine(plugins, { id, kind });
  return engine ? <EngineIcon engineId={engine.id} mark={engine.mark} size={14} /> : <KindMark kind={kind} size="small" />;
}

function EngineChip({ id, kind, plugins }: { id: string; kind: DatabaseKind; plugins: Plugin[] }) {
  const engine = findEngine(plugins, { id, kind });
  const name = engine?.name ?? kindInfo(kind).name;
  return (
    <span className={styles.chip}>
      <EngineMark id={id} kind={kind} plugins={plugins} />
      <span className={styles.truncate} title={name}>
        {name}
      </span>
    </span>
  );
}

// Grouped by access, write first: the connections to the database decide which line a service lands on.
function UsedBy({ row }: { row: DatabaseRow }) {
  const t = useT("database");
  if (row.usedBy.length === 0) return <span className={styles.none}>{t("list.unused")}</span>;
  const lines = (["readwrite", "read"] as const)
    .map((level) => ({ level, names: row.usedBy.filter((use) => use.level === level).map((use) => use.name) }))
    .filter((line) => line.names.length > 0);
  return (
    <span className={styles.talks}>
      {lines.map(({ level, names }) => (
        <span key={level} className={styles.talkLine}>
          <span className={level === "readwrite" ? styles.write : styles.read}>{t(levelKey(level))}</span>{" "}
          <span className={styles.truncate} title={names.join(", ")}>
            {names.join(", ")}
          </span>
        </span>
      ))}
    </span>
  );
}
