"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Checkbox, type SelectOption } from "@/components/ui";
import type { EnumResponse } from "@core/schemas/enum";
import type { DocumentValidation } from "@core/schemas/resource";
import type { BsonType, CollectionBody, CollectionField, CollectionIndex, CollectionResponse } from "@core/schemas/collection";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useCollectionMutations } from "../../hooks";
import DeleteCollectionDialog from "../DeleteCollectionDialog/DeleteCollectionDialog";
import { flattenFields, indexForReference, indexRows, putField, removeField, siblingsAt, type ReferenceContext } from "../../model";
import FieldPanel from "../FieldPanel/FieldPanel";
import IndexPanel from "../IndexPanel/IndexPanel";
import FieldTable from "./FieldTable";
import IndexTable from "./IndexTable";
import styles from "./CollectionEditor.module.scss";

type Props = {
  projectId: string;
  collection: CollectionResponse;
  context: ReferenceContext;
  enums?: EnumResponse[];
  validation: DocumentValidation;
  dataTypeName?: string;
  onDeleted: () => void;
};

type View = "fields" | "indexes";
type Panel = { kind: "field"; parent: string[]; editing: string | null } | { kind: "index" } | null;

const bodyOf = (collection: CollectionResponse): CollectionBody => ({
  name: collection.name,
  description: collection.description ?? null,
  dataTypeId: collection.dataTypeId ?? null,
  timestamps: collection.timestamps,
  fields: collection.fields,
  indexes: collection.indexes,
});

function referenceOptionsFor(context: ReferenceContext, type: BsonType): SelectOption[] {
  const databaseName = (id: string) => context.databases.find((database) => database.id === id)?.name ?? "";
  if (type === "objectId") return context.collections.map((entry) => ({ value: `collection:${entry.id}`, label: `${entry.name}._id`, group: databaseName(entry.databaseId) }));
  return context.tables.map((entry) => ({ value: `table:${entry.id}`, label: entry.name, group: databaseName(entry.databaseId) }));
}

const NO_ENUMS: EnumResponse[] = [];

export default function CollectionEditor({ projectId, collection, context, enums = NO_ENUMS, validation, dataTypeName, onDeleted }: Props) {
  const t = useT("collection");
  const { replace } = useCollectionMutations(projectId);
  const [view, setView] = useState<View>("fields");
  const [panel, setPanel] = useState<Panel>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const indexCount = indexRows(collection).length;

  const save = (patch: Partial<CollectionBody>, message: string, onDone?: () => void) =>
    replace.mutate(
      { id: collection.id, data: { ...bodyOf(collection), ...patch } },
      {
        onSuccess: () => {
          toast.success(message);
          onDone?.();
        },
        onError: (e) => toast.error(apiErrorMessage(e, "ERR_CLIENT_COLLECTION_SAVE_FAILED")),
      },
    );

  const saveField = (parent: string[], previousName: string | null, field: CollectionField) =>
    save({ fields: putField(collection.fields, parent, previousName, field) }, translate("collection", previousName ? "editor.saved" : "editor.added", { name: field.name }), () => setPanel(null));

  const deleteField = (path: string[]) => save({ fields: removeField(collection.fields, path) }, translate("collection", "editor.removed", { name: path.at(-1) }), () => setPanel(null));

  const addIndex = (index: CollectionIndex) => save({ indexes: [...collection.indexes, index] }, translate("collection", "editor.indexAdded", { name: index.name }), () => setPanel(null));


  const editingRow = panel?.kind === "field" && panel.editing !== null ? flattenFields(collection.fields).find((row) => row.path.join(".") === [...panel.parent, panel.editing].join(".")) : undefined;

  return (
    <div className={styles.editor}>
      {confirmDelete && (
        <DeleteCollectionDialog projectId={projectId} collection={collection} onClose={() => setConfirmDelete(false)} onDeleted={onDeleted} />
      )}
      <div className={styles.head}>
        <div className={styles.titleLine}>
          <h2 className={styles.name}>{collection.name}</h2>
          <span className={styles.chipGood}>{t("editor.validation", { mode: validation })}</span>
          {dataTypeName && <span className={styles.chipLink}>{t("editor.fromType", { name: dataTypeName })}</span>}
        </div>
        <div className={styles.toolbar}>
          <div className={styles.segmented} role="group" aria-label={t("editor.view")}>
            {(["fields", "indexes"] as const).map((entry) => (
              <button
                key={entry}
                type="button"
                aria-pressed={view === entry}
                className={view === entry ? styles.segmentActive : styles.segment}
                onClick={() => {
                  setView(entry);
                  setPanel(null);
                }}>
                {entry === "fields" ? t("editor.fields") : t("editor.indexes", { count: indexCount })}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="secondary-button medium-button"
            onClick={() => setPanel(view === "fields" ? { kind: "field", parent: [], editing: null } : { kind: "index" })}>
            <Plus size={13} strokeWidth={2.2} />
            {view === "fields" ? t("editor.field") : t("editor.index")}
          </button>
          <button type="button" className="secondary-button medium-button" onClick={() => setConfirmDelete(true)}>
            {t("editor.deleteShort")}
          </button>
        </div>
      </div>
      {collection.description && <p className={styles.description}>{collection.description}</p>}

      <div className={panel ? styles.bodyWithPanel : styles.body}>
        <div className={styles.main}>
          {view === "fields" ? (
            <>
              <FieldTable
                databaseId={collection.databaseId}
                fields={collection.fields}
                timestamps={collection.timestamps}
                selected={panel?.kind === "field" && panel.editing !== null ? [...panel.parent, panel.editing].join(".") : null}
                context={context}
                enums={enums}
                onOpen={(path) => setPanel({ kind: "field", parent: path.slice(0, -1), editing: path.at(-1)! })}
                onAddInside={(path) => setPanel({ kind: "field", parent: path, editing: null })}
              />
              <Checkbox className={styles.timestamps}>
                <Checkbox.Input
                  checked={collection.timestamps}
                  onChange={(e) => save({ timestamps: e.target.checked }, t(e.target.checked ? "editor.timestampsAdded" : "editor.timestampsRemoved"))}
                />
                <Checkbox.Indicator />
                <Checkbox.Label>{t("editor.timestamps")}</Checkbox.Label>
              </Checkbox>
            </>
          ) : (
            <IndexTable
              collection={collection}
              onRemove={(name) => save({ indexes: collection.indexes.filter((index) => index.name !== name) }, t("editor.indexRemoved", { name }))}
              onIndexReference={(path) => addIndex(indexForReference(path))}
            />
          )}
        </div>
        {panel?.kind === "field" && (
          <FieldPanel
            key={`${panel.parent.join(".")}:${panel.editing ?? "new"}`}
            field={editingRow?.field ?? null}
            parentPath={panel.parent}
            siblings={siblingsAt(collection.fields, panel.parent)}
            referenceOptions={(type) => referenceOptionsFor(context, type)}
            enums={enums}
            documentsNote={t("editor.documentsNote")}
            onSave={(field, previousName) => saveField(panel.parent, previousName, field)}
            onDelete={editingRow ? () => deleteField(editingRow.path) : undefined}
            onCancel={() => setPanel(null)}
          />
        )}
        {panel?.kind === "index" && <IndexPanel fields={collection.fields} existing={indexRows(collection)} onSave={addIndex} onCancel={() => setPanel(null)} />}
      </div>
    </div>
  );
}
