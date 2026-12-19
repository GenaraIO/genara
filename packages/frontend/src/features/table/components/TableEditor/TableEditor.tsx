"use client";

import { useMemo, useState } from "react";
import { EnumValuesDialog, EnumValuesIconButton, buildEnumTypeValue, listEnumColumnTypes, listEnumMembers, readEnumTypeValue } from "@/features/enum";
import { findListTypes, usePlugins, type ListTypeOffer } from "@/features/plugin";
import { Link2, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { COLUMN_TYPES, FOREIGN_KEY_ON_DELETE, listColumnNames } from "@genara-io/model";
import { ContextMenu, Select, Textbox } from "@/components/ui";
import { errorText, translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import type { EnumResponse } from "@core/schemas/enum";
import type { ColumnType, OnDelete, TableResponse } from "@core/schemas/table";
import { useDraftDesignHints, useTableMutations } from "../../hooks";
import DeleteTableDialog from "../DeleteTableDialog/DeleteTableDialog";
import { extractedTable, type DesignFix, type DesignHint } from "../../design-hints";
import DesignHints from "../DesignHints/DesignHints";
import IndexList from "./IndexList";
import {
  dropFromIndexes,
  draftIssues,
  fromDraft,
  isLogical,
  newColumnKey,
  referenceOptions,
  referenceValue,
  tableFingerprint,
  toDraft,
  type ColumnDraft,
  type TableDraft,
} from "../../model";
import styles from "./TableEditor.module.scss";

type DatabaseRef = { id: string; name: string };
type Props = {
  projectId: string;
  databaseId: string;
  table?: TableResponse;
  tables: TableResponse[];
  databases: DatabaseRef[];
  // The project's enums, offered as column types.
  enums?: EnumResponse[];
  readOnly?: boolean;
  // A table's own id, or a fresh one per new table: the key its unsaved state is kept under.
  draftId: string;
  onSaved: (table: TableResponse) => void;
  onDeleted: () => void;
};

const NO_ENUMS: EnumResponse[] = [];
const TYPE_OPTIONS = COLUMN_TYPES.map((type) => ({ value: type, label: type }));

export default function TableEditor({ projectId, databaseId, table, tables, databases, enums = NO_ENUMS, readOnly = false, draftId, onSaved, onDeleted }: Props) {
  const t = useT("table");
  const onDeleteOptions = [
    { value: "", label: t("onDelete.default") },
    ...FOREIGN_KEY_ON_DELETE.map((value) => ({ value, label: value })),
  ];
  const [draft, setDraft] = useState<TableDraft>(() => toDraft(table));
  const change = (next: TableDraft | ((current: TableDraft) => TableDraft)) =>
    setDraft(typeof next === "function" ? next(draft) : next);
  // What is saved: follows the table after a save, so the draft drops itself once nothing differs.
  const baseline = useMemo(() => toDraft(table), [table]);
  const isDirty = tableFingerprint(draft) !== tableFingerprint(baseline);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [triedSave, setTriedSave] = useState(false);
  const { create, replace } = useTableMutations(projectId);
  const busy = create.isPending || replace.isPending;

  const body = useMemo(() => fromDraft(draft, tables, databaseId), [draft, tables, databaseId]);
  const issues = useMemo(() => draftIssues(body, table?.id ?? "new", databaseId, tables, databases, enums), [body, table?.id, databaseId, tables, databases, enums]);
  const groups = useMemo(() => referenceGroups(body, tables, databaseId), [body, tables, databaseId]);
  const plugins = usePlugins(projectId);
  const listTypes = useMemo(() => findListTypes(plugins.data ?? [], { id: databaseId, kind: "relational" }), [plugins.data, databaseId]);
  // Judged by the server on the draft as typed, against the saved state of every other table in the project.
  const typed = useMemo(
    () => ({
      id: table?.id ?? draftId,
      name: body.name,
      columns: body.columns.map(({ id, name, type, primaryKey, listType, enumId }) => ({ id, name, type, primaryKey, listType, enumId })),
      foreignKeys: body.foreignKeys.map(({ columnIds, targetTableId }) => ({ columnIds, targetTableId })),
    }),
    [body, table?.id, draftId],
  );
  const hints = useDraftDesignHints(projectId, typed);

  const setColumn = (id: string, patch: Partial<ColumnDraft>) =>
    change((current) => {
      return { ...current, columns: current.columns.map((column) => (column.id === id ? { ...column, ...patch } : column)) };
    });
  const addColumn = () =>
    change((current) => ({ ...current, columns: [...current.columns, { id: newColumnKey(), name: "", type: "text", reference: "" }] }));
  const removeColumn = (id: string) =>
    change((current) => ({
      ...current,
      columns: current.columns.filter((column) => column.id !== id),
      indexes: dropFromIndexes(current.indexes, id),
    }));
  const setOnDelete = (targetTableId: string, value: string) =>
    change((current) => ({ ...current, onDelete: { ...current.onDelete, [targetTableId]: value as OnDelete | "" } }));

  const save = () => {
    setTriedSave(true);
    if (issues.length > 0) return;
    const done = {
      onSuccess: (saved: TableResponse) => {
        toast.success(translate("table", "toast.saved", { name: saved.name }));
        onSaved(saved);
      },
      onError: (e: unknown) => toast.error(apiErrorMessage(e, "ERR_CLIENT_TABLE_SAVE_FAILED")),
    };
    if (table) replace.mutate({ id: table.id, data: body }, done);
    else create.mutate({ ...body, databaseId }, done);
  };

  const discard = () => setDraft(toDraft(table));

  // Hints are judged on this draft, so the column a fix names is in it.
  const fixHint = (fix: DesignFix) => {
    const column = draft.columns.find((each) => each.name.trim() === fix.column)!;
    if (fix.kind === "set-type") return setColumn(column.id, { type: fix.type });
    if (fix.kind === "set-reference") {
      const targetKey = tables.find((each) => each.id === fix.targetTableId)?.columns.find((each) => each.name === fix.targetColumn);
      return targetKey ? setColumn(column.id, { reference: referenceValue(fix.targetTableId, targetKey.id) }) : undefined;
    }
    if (fix.kind === "set-enum") return setColumn(column.id, { enumId: fix.enumId, enumValues: undefined, reference: "" });
    if (fix.kind === "drop-column") return removeColumn(column.id);
    if (fix.kind === "create-reference-table") {
      const key = { id: newColumnKey(), name: "id", type: fix.keyType, primaryKey: true as const };
      return create.mutate(
        { name: fix.table, description: null, databaseId, columns: [key], foreignKeys: [] },
        {
          onSuccess: (created) => {
            setColumn(column.id, { reference: referenceValue(created.id, key.id) });
            toast.success(t("toast.created", { name: created.name }));
          },
          onError: (e: unknown) => toast.error(apiErrorMessage(e, "ERR_CLIENT_TABLE_SAVE_FAILED")),
        },
      );
    }
    // fixable() below offers this one only for a saved table.
    create.mutate(extractedTable(table!, column, fix.table), {
      onSuccess: (created) => {
        removeColumn(column.id);
        toast.success(t("hints.moved", { column: column.name, table: created.name }), { detail: t("hints.movedDetail") });
      },
      onError: (e: unknown) => toast.error(apiErrorMessage(e, "ERR_CLIENT_TABLE_SAVE_FAILED")),
    });
  };
  // Moving a list out needs this table's saved key to point back at.
  const fixable = (hint: DesignHint) => (table ? hint : { ...hint, fixes: hint.fixes.filter((fix) => fix.kind !== "extract-list") });


  return (
    <div className={styles.editor}>
      {confirmDelete && table && (
        <DeleteTableDialog projectId={projectId} table={table} onClose={() => setConfirmDelete(false)} onDeleted={onDeleted} />
      )}

      <div className={styles.head}>
        {readOnly ? (
          <span className={styles.readOnlyName} title={draft.name}>
            {draft.name}
          </span>
        ) : (
          <div className={styles.nameField}>
            <Textbox.Root>
              <Textbox.InputWrapper cell>
                <Textbox.Input
                  mono
                  aria-label={t("name")}
                  title={draft.name || undefined}
                  value={draft.name}
                  placeholder="table_name"
                  onChange={(e) => change({ ...draft, name: e.target.value })}
                />
              </Textbox.InputWrapper>
            </Textbox.Root>
          </div>
        )}
        {readOnly && <span className={styles.readOnlyNote}>{t("readOnly")}</span>}
        {!readOnly && (
          <div className={styles.headActions}>
            <button type="button" className="secondary-button small-button" onClick={addColumn}>
              <Plus size={13} strokeWidth={2.2} />
              {t("column")}
            </button>
            {table && (
              <ContextMenu>
                <ContextMenu.Trigger trigger="click" align="end">
                  <button type="button" className={styles.menuButton} aria-label={t("options")} disabled={busy}>
                    <MoreHorizontal size={16} />
                  </button>
                </ContextMenu.Trigger>
                <ContextMenu.Content>
                  <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={() => setConfirmDelete(true)}>
                    {t("delete")}
                  </ContextMenu.DestructiveItem>
                </ContextMenu.Content>
              </ContextMenu>
            )}
          </div>
        )}
      </div>

      {(!readOnly || draft.description) && (
        <div className={styles.descriptionField}>
          <Textbox.Root label={t("description")} isOptionalLabel={!readOnly}>
            <Textbox.TextArea
              rows={2}
              maxLength={500}
              className="input-secondary"
              value={draft.description}
              placeholder={t("descriptionPlaceholder")}
              readOnly={readOnly}
              onChange={(e) => change({ ...draft, description: e.target.value })}
            />
          </Textbox.Root>
        </div>
      )}

      <div className={styles.gridScroll}>
        <div className={styles.grid} role="table" aria-label={t("columns")}>
          <div className={`${styles.row} ${styles.headRow}`} role="row">
            <span role="columnheader">{t("column")}</span>
            <span role="columnheader">{t("head.type")}</span>
            <span role="columnheader">{t("head.key")}</span>
            <span role="columnheader">{t("head.null")}</span>
            <span role="columnheader">{t("head.default")}</span>
            <span role="columnheader">{t("head.references")}</span>
            <span role="columnheader">{t("head.description")}</span>
            <span role="columnheader" aria-label={t("remove")} />
          </div>
          {draft.columns.map((column) => (
            <ColumnRow
              key={column.id}
              column={column}
              readOnly={readOnly}
              options={referenceOptions(column.type, tables.filter((each) => each.id !== table?.id), databases, databaseId)}
              logical={isLogicalReference(column.reference, tables, databaseId)}
              listTypes={listTypes}
              enums={enums}
              onChange={(patch) => setColumn(column.id, patch)}
              onRemove={() => removeColumn(column.id)}
            />
          ))}
        </div>
      </div>

      {groups.length > 0 && (
        <div className={styles.references}>
          {groups.map((group) => (
            <div key={group.targetTableId} className={group.logical ? styles.referenceLogical : styles.referenceReal}>
              <Link2 size={14} strokeWidth={1.8} />
              <span className={styles.referenceText}>
                <span className={styles.mono}>({group.columns.join(", ")})</span> → <span className={styles.mono}>{group.label}</span>
                {group.logical && <span className={styles.referenceHint}>{t("logicalHint")}</span>}
              </span>
              {!group.logical && (
                <Select.Root className={styles.onDelete}>
                  <Select.Input
                    ariaLabel={t("onDeleteOf", { target: group.label })}
                    value={draft.onDelete[group.targetTableId] ?? ""}
                    onValueChange={(value) => setOnDelete(group.targetTableId, value)}
                    options={onDeleteOptions}
                    disabled={readOnly}
                  />
                </Select.Root>
              )}
            </div>
          ))}
        </div>
      )}

      <IndexList
        indexes={draft.indexes}
        columns={draft.columns.filter((column) => column.name.trim()).map((column) => ({ id: column.id, name: column.name.trim() }))}
        readOnly={readOnly}
        onChange={(indexes) => change((current) => ({ ...current, indexes }))}
      />

      <DesignHints hints={hints.map(fixable)} onFix={readOnly || busy ? undefined : fixHint} />

      {triedSave && issues.length > 0 && (
        <ul className={styles.issues}>
          {issues.map((code) => (
            <li key={code}>{errorText(code)}</li>
          ))}
        </ul>
      )}

      {!readOnly && (isDirty || !table) && (
        <div className={styles.footerPending}>
          <span className={styles.footerText} role="status">
            {table ? (
              t.rich("unsaved", { code: (chunks) => <code title={table.name}>{chunks}</code> }, { name: table.name })
            ) : (
              t("newNotCreated")
            )}
          </span>
          {table && isDirty && (
            <button type="button" className="secondary-button small-button" disabled={busy} onClick={discard}>
              {t("discard")}
            </button>
          )}
          <button type="button" className={styles.saveButton} disabled={busy} onClick={save}>
            {busy ? t("saving") : table ? t("save") : t("create")}
          </button>
        </div>
      )}
    </div>
  );
}

function ColumnRow({
  column,
  readOnly,
  options,
  logical,
  listTypes,
  enums,
  onChange,
  onRemove,
}: {
  column: ColumnDraft;
  readOnly: boolean;
  options: ReturnType<typeof referenceOptions>;
  logical: boolean;
  listTypes: ListTypeOffer[];
  enums: EnumResponse[];
  onChange: (patch: Partial<ColumnDraft>) => void;
  onRemove: () => void;
}) {
  const t = useT("table");
  const named = column.name || t("columnFallback");
  const namedCap = column.name || t("columnFallbackCap");
  const offered = listTypes.filter((offer) => offer.elementTypes.includes(column.type));
  const holdsList = Boolean(column.listType);
  const keepsList = (type: ColumnType) => listTypes.some((offer) => offer.ref === column.listType && offer.elementTypes.includes(type));
  const target = column.enumId === undefined ? undefined : enums.find((each) => each.id === column.enumId);
  const typeOptions = [
    ...TYPE_OPTIONS,
    ...enums.map((each) => ({ value: buildEnumTypeValue(each.id), label: each.name, group: t("group.enums") })),
    ...(column.enumId !== undefined && !target ? [{ value: buildEnumTypeValue(column.enumId), label: t("enumUnknown"), group: t("group.enums") }] : []),
  ];
  const pickType = (value: string) => {
    const enumId = readEnumTypeValue(value);
    const chosen = enumId === undefined ? undefined : enums.find((each) => each.id === enumId);
    const type = chosen ? (listEnumColumnTypes(chosen.kind).includes(column.type) ? column.type : listEnumColumnTypes(chosen.kind)[0]!) : (value as ColumnType);
    const clearsList = holdsList && !keepsList(type);
    onChange({ type, enumId: chosen?.id, enumValues: undefined, reference: "", ...(clearsList ? { listType: undefined } : {}) });
  };
  return (
    <div className={styles.row} role="row">
      <span role="cell">
        <Textbox.Root>
          <Textbox.InputWrapper cell>
            <Textbox.Input
              mono
              aria-label={t("columnName")}
              title={column.name || undefined}
              value={column.name}
              placeholder="column_name"
              readOnly={readOnly}
              onChange={(e) => onChange({ name: e.target.value })}
            />
          </Textbox.InputWrapper>
        </Textbox.Root>
      </span>
      <span role="cell" className={styles.typeCell}>
        <span className={styles.cellSelect}>
          <Select.Root>
            <Select.Input
              ariaLabel={t("typeOf", { name: named })}
              value={column.enumId === undefined ? column.type : buildEnumTypeValue(column.enumId)}
              options={typeOptions}
              disabled={readOnly}
              onValueChange={pickType}
            >
              <Select.Search placeholder={t("searchColumnTypes")} />
              <Select.Options />
            </Select.Input>
          </Select.Root>
        </span>
        {target && <EnumValuesIconButton target={target} />}
        {target && <EnumValuesDialog className={styles.enumChips} target={target} members={listEnumMembers(target, column.enumValues)} limit={4} />}
        {(holdsList || offered.length > 0) && (
          <button
            type="button"
            className={holdsList ? styles.listOn : styles.listOff}
            aria-label={t("holdsList", { name: namedCap })}
            aria-pressed={holdsList}
            title={holdsList ? t("listOn") : t("listOff")}
            disabled={readOnly}
            onClick={() => onChange({ listType: holdsList ? undefined : offered[0]!.ref })}>
            []
          </button>
        )}
        {holdsList && offered.length > 1 && (
          <span className={styles.cellSelect}>
            <Select.Root>
              <Select.Input
                ariaLabel={t("listTypeOf", { name: namedCap })}
                value={column.listType}
                // Two plugins may offer a list of the same name; the reference then tells them apart.
                options={offered.map((offer) => ({ value: offer.ref, label: offered.filter((other) => other.name === offer.name).length > 1 ? `${offer.name} · ${offer.ref}` : offer.name }))}
                disabled={readOnly}
                onValueChange={(ref) => onChange({ listType: ref })}
              />
            </Select.Root>
          </span>
        )}
      </span>
      <span role="cell" className={styles.keyCell}>
        <button
          type="button"
          className={column.primaryKey ? styles.keyOn : styles.keyOff}
          aria-label={t("partOfKey", { name: namedCap })}
          aria-pressed={Boolean(column.primaryKey)}
          disabled={readOnly}
          onClick={() => onChange({ primaryKey: !column.primaryKey || undefined })}>
          {column.primaryKey ? "PK" : "—"}
        </button>
        {column.reference && <span className={styles.foreignKey}>FK</span>}
      </span>
      <span role="cell">
        <button
          type="button"
          className={column.nullable ? styles.nullYes : styles.nullNo}
          aria-label={t("mayBeEmpty", { name: namedCap })}
          aria-pressed={Boolean(column.nullable)}
          disabled={readOnly}
          onClick={() => onChange({ nullable: !column.nullable || undefined })}>
          {column.nullable ? t("yes") : t("no")}
        </button>
      </span>
      <span role="cell">
        <Textbox.Root>
          <Textbox.InputWrapper cell>
            <Textbox.Input
              mono
              aria-label={t("defaultOf", { name: named })}
              title={column.default || undefined}
              value={column.default ?? ""}
              placeholder="—"
              readOnly={readOnly}
              onChange={(e) => onChange({ default: e.target.value })}
            />
          </Textbox.InputWrapper>
        </Textbox.Root>
      </span>
      <span role="cell" className={`${styles.cellSelect} ${logical ? styles.logicalCell : ""}`}>
        <Select.Root>
          <Select.Input
            ariaLabel={t("foreignKeyOf", { name: named })}
            placeholder="—"
            value={column.reference}
            options={[{ value: "", label: t("noReference") }, ...options]}
            disabled={readOnly}
            onValueChange={(value) => onChange({ reference: value })}
          >
            <Select.Search placeholder={t("searchTables")} />
            <Select.Options />
          </Select.Input>
        </Select.Root>
      </span>
      <span role="cell">
        <Textbox.Root>
          <Textbox.InputWrapper cell>
            <Textbox.Input
              aria-label={t("descriptionOf", { name: named })}
              title={column.description || undefined}
              value={column.description ?? ""}
              placeholder="—"
              maxLength={500}
              readOnly={readOnly}
              onChange={(e) => onChange({ description: e.target.value || undefined })}
            />
          </Textbox.InputWrapper>
        </Textbox.Root>
      </span>
      <span role="cell" className={styles.removeCell}>
        {!readOnly && (
          <button type="button" className={styles.iconButton} aria-label={t("removeColumn", { name: named })} onClick={onRemove}>
            <Trash2 size={13} strokeWidth={2} />
          </button>
        )}
      </span>
    </div>
  );
}

function isLogicalReference(reference: string, tables: TableResponse[], databaseId: string): boolean {
  if (!reference) return false;
  const target = tables.find((table) => reference.startsWith(`${table.id}::`));
  return target ? isLogical(databaseId, target) : false;
}

function referenceGroups(body: ReturnType<typeof fromDraft>, tables: TableResponse[], databaseId: string) {
  return body.foreignKeys.map((foreignKey) => {
    const target = tables.find((table) => table.id === foreignKey.targetTableId);
    return {
      targetTableId: foreignKey.targetTableId,
      columns: listColumnNames(body, foreignKey.columnIds),
      label: target ? `${target.name}(${listColumnNames(target, foreignKey.targetColumnIds).join(", ")})` : foreignKey.targetTableId,
      logical: target ? isLogical(databaseId, target) : false,
    };
  });
}
