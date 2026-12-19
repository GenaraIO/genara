"use client";

import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { Textbox } from "@/components/ui";
import { CollectionEditor, FromDataTypeModal, NewCollectionModal, useCollections, type CollectionResponse, type ReferenceContext } from "@/features/collection";
import { useDataTypes } from "@/features/data-type";
import { useEnums } from "@/features/enum";
import { useTables } from "@/features/table";
import { errorText, useT } from "@/i18n";
import type { ResourceResponse } from "@core/schemas/resource";
import type { ProjectRef } from "@/utils/routes";
import EmptyCollections from "../EmptyCollections/EmptyCollections";
import { kindOf } from "../../kinds";
import styles from "./CollectionWorkspace.module.scss";

type Props = { projectId: string; projectRef: ProjectRef; database: ResourceResponse; databases: ResourceResponse[] };
type Modal = { kind: "blank" } | { kind: "from-type"; dataTypeId?: string } | null;

export default function CollectionWorkspace({ projectId, projectRef, database, databases }: Props) {
  const t = useT("database");
  const collectionsQuery = useCollections(projectId);
  const { data: tables = [] } = useTables(projectId);
  const { data: dataTypes = [] } = useDataTypes(projectId);
  const { data: enums } = useEnums(projectId);
  const [chosen, setChosen] = useState<string | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [query, setQuery] = useState("");

  if (collectionsQuery.isError) return <p className={styles.loadError}>{errorText("ERR_CLIENT_COLLECTION_LOAD_FAILED")}</p>;
  if (collectionsQuery.isLoading) return null;

  const collections = collectionsQuery.data ?? [];
  const own = collections.filter((collection) => collection.databaseId === database.id).sort((a, b) => a.name.localeCompare(b.name));
  const visible = own.filter((collection) => collection.name.toLowerCase().includes(query.trim().toLowerCase()));
  const selected = own.find((collection) => collection.id === chosen) ?? own[0];
  const context: ReferenceContext = {
    collections,
    tables: tables.map((table) => ({ id: table.id, name: table.name, databaseId: table.databaseId })),
    databases: databases.map((entry) => ({ id: entry.id, name: entry.name, kind: kindOf(entry) })),
  };
  const open = (collection: CollectionResponse) => {
    setModal(null);
    setChosen(collection.id);
  };

  const modals = (
    <>
      {modal?.kind === "blank" && (
        <NewCollectionModal projectId={projectId} databaseId={database.id} takenNames={own.map((entry) => entry.name)} onCancel={() => setModal(null)} onCreated={open} />
      )}
      {modal?.kind === "from-type" && (
        <FromDataTypeModal
          projectId={projectId}
          databaseId={database.id}
          dataTypes={dataTypes}
          collections={collections}
          tables={context.tables}
          initialDataTypeId={modal.dataTypeId}
          onCancel={() => setModal(null)}
          onCreated={open}
        />
      )}
    </>
  );

  if (own.length === 0) {
    return (
      <>
        {modals}
        <EmptyCollections
          projectRef={projectRef}
          database={database}
          dataTypes={dataTypes}
          collections={collections}
          tables={context.tables}
          onBlank={() => setModal({ kind: "blank" })}
          onFromDataTypes={(dataTypeId) => setModal({ kind: "from-type", dataTypeId })}
        />
      </>
    );
  }

  return (
    <div className={styles.layout}>
      {modals}
      <aside className={styles.sidebar} aria-label={t("ws.collections")}>
        <Textbox.Root>
          <Textbox.InputWrapper className="input-secondary">
            <Search size={13} aria-hidden="true" />
            <Textbox.Input
              aria-label={t("ws.searchCollections")}
              placeholder={
                own.length > 1
                  ? t("ws.searchCollectionsCount", { count: own.length })
                  : t("ws.searchCollections")
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </Textbox.InputWrapper>
        </Textbox.Root>
        <nav aria-label={t("ws.collectionsOf")} className={styles.rail}>
          {visible.map((collection) => (
            <button
              key={collection.id}
              type="button"
              className={collection.id === selected?.id ? styles.linkActive : styles.link}
              aria-current={collection.id === selected?.id || undefined}
              onClick={() => setChosen(collection.id)}>
              <span className={styles.name} title={collection.name}>
                {collection.name}
              </span>
              <span className={styles.count}>{collection.fields.length}</span>
            </button>
          ))}
          {visible.length === 0 && <p className={styles.hint}>{t("ws.noCollectionMatch")}</p>}
        </nav>
        <div className={styles.sidebarActions}>
          <button type="button" className="secondary-button small-button" onClick={() => setModal({ kind: "blank" })}>
            <Plus size={12} strokeWidth={2.2} />
            {t("ws.newCollection")}
          </button>
          <button type="button" className="secondary-button small-button" onClick={() => setModal({ kind: "from-type" })}>
            {t("ws.fromTypes")}
          </button>
        </div>
      </aside>
      <section className={styles.main}>
        {selected && (
          <CollectionEditor
            enums={enums}
            key={selected.id}
            projectId={projectId}
            collection={selected}
            context={context}
            validation={database.validation ?? "strict"}
            dataTypeName={dataTypes.find((dataType) => dataType.id === selected.dataTypeId)?.name}
            onDeleted={() => setChosen(null)}
          />
        )}
      </section>
    </div>
  );
}
