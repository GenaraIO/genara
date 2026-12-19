"use client";

import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import { Braces, ChevronDown, Copy, FileJson, List, Plus, Search } from "lucide-react";
import { ContextMenu, Textbox, useContextMenuClose, type SelectOption } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import type { DataTypeResponse } from "@core/schemas/data-type";
import { isValidTypeScriptIdentifier } from "@core/utils/typeScriptIdentifier";
import { findSelectableBases } from "../../inheritance";
import type { PrefilledField } from "../../types";
import ImportJsonDialog from "./ImportJsonDialog";
import { pickStarterBases } from "./starterBases";
import styles from "./EmptyFields.module.scss";

interface EmptyFieldsProps {
  /** The project's saved types: sources to copy from and bases to start from. */
  dataTypes: DataTypeResponse[];
  dataTypeId?: string;
  baseTypeIds: string[];
  /** Fields reached through the bases; the type can already be created with them. */
  inheritedCount: number;
  typeOptions: SelectOption[];
  isEnum?: boolean;
  readOnly?: boolean;
  onAddField: (name: string) => void;
  onAddFields: (fields: PrefilledField[]) => void;
  onAddBase: (dataTypeId: string) => void;
}

const SEARCH_FROM = 7;
const ENABLED_ITEM = '[role="menuitem"]:not([aria-disabled="true"])';

const copyFields = (dataType: DataTypeResponse): PrefilledField[] =>
  dataType.fields.map((field) => ({
    name: field.name,
    type: field.type,
    isRequired: field.isRequired ?? false,
    isArray: field.isArray ?? false,
    description: field.description ?? undefined,
    ...(field.constraints ? { constraints: field.constraints } : {}),
    ...(field.enumId ? { enumId: field.enumId, enumValues: field.enumValues ?? undefined } : {}),
    ...(field.ruleSetId ? { ruleSetId: field.ruleSetId } : {}),
  }));

function CopyFieldsList({
  sources,
  onPick,
}: {
  sources: DataTypeResponse[];
  onPick: (type: DataTypeResponse) => void;
}) {
  const t = useT("dataType");
  const close = useContextMenuClose();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const matches = sources.filter((source) => source.name.toLowerCase().includes(needle));

  // The menu's own keys leave a search field alone, so the search hands over to the list.
  const handleSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "Enter") return;
    event.preventDefault();
    const first = matches.find((source) => source.fields.length > 0);
    if (event.key === "Enter" && first) {
      onPick(first);
      close();
      return;
    }
    event.currentTarget.closest('[role="menu"]')?.querySelector<HTMLElement>(ENABLED_ITEM)?.focus();
  };

  return (
    <>
      {sources.length >= SEARCH_FROM && (
        <label className={styles.menuSearch}>
          <Search size={13} aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleSearchKey}
            placeholder={t("empty.copy.search")}
            aria-label={t("empty.copy.search")}
            autoFocus
          />
        </label>
      )}
      <div className={styles.menuList}>
        {matches.length === 0 && <p className={styles.menuNote}>{t("empty.copy.noMatches")}</p>}
        {matches.map((source) => (
          <ContextMenu.Item
            key={source.id}
            disabled={source.fields.length === 0}
            trailing={
              <span className={styles.menuCount}>
                {t("fields", { count: source.fields.length })}
              </span>
            }
            onClick={() => onPick(source)}>
            <span title={source.name}>{source.name}</span>
          </ContextMenu.Item>
        ))}
      </div>
    </>
  );
}

function CopyFieldsMenu({
  sources,
  onPick,
}: {
  sources: DataTypeResponse[];
  onPick: (type: DataTypeResponse) => void;
}) {
  const t = useT("dataType");
  return (
    <ContextMenu className={styles.copyMenu}>
      <ContextMenu.Trigger trigger="click">
        <button type="button" className={styles.secondaryAction} aria-haspopup="menu">
          <Copy size={13} aria-hidden="true" />
          {t("empty.copy.button")}
          <ChevronDown size={13} aria-hidden="true" />
        </button>
      </ContextMenu.Trigger>
      <ContextMenu.Content className={styles.copyMenuContent}>
        <CopyFieldsList sources={sources} onPick={onPick} />
      </ContextMenu.Content>
    </ContextMenu>
  );
}

/** What a new type shows before its first own field: one input to start, two shortcuts, base chips. */
export default function EmptyFields({
  dataTypes,
  dataTypeId,
  baseTypeIds,
  inheritedCount,
  typeOptions,
  isEnum = false,
  readOnly = false,
  onAddField,
  onAddFields,
  onAddBase,
}: EmptyFieldsProps) {
  const t = useT("dataType");
  const titleId = useId();
  const inputId = useId();
  const errorId = useId();
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const [isImportOpen, setImportOpen] = useState(false);
  const sources = dataTypes.filter((dataType) => dataType.id !== dataTypeId);
  const starters = isEnum
    ? []
    : pickStarterBases(findSelectableBases(dataTypeId, baseTypeIds, dataTypes), dataTypes);
  const Icon = isEnum ? List : Braces;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    if (!isValidTypeScriptIdentifier(trimmed)) {
      setNameError(errorText("ERR_FIELD_NAME_INVALID_IDENTIFIER"));
      return;
    }
    onAddField(trimmed);
  };

  const title = isEnum
    ? t("empty.values.title")
    : inheritedCount > 0
      ? t("empty.ownTitle")
      : t("empty.title");
  const hint = isEnum
    ? t("empty.values.hint")
    : inheritedCount > 0
      ? t("empty.inheritedHint", { count: inheritedCount })
      : t("empty.hint");

  return (
    <section className={styles.root} aria-labelledby={titleId}>
      <span className={styles.tile} aria-hidden="true">
        <Icon size={20} />
      </span>
      <div className={styles.intro}>
        <h3 id={titleId} className={styles.title}>
          {title}
        </h3>
        <p className={styles.hint}>{hint}</p>
      </div>

      {!readOnly && (
        <form className={styles.firstField} onSubmit={submit} noValidate>
          <div className={styles.firstFieldRow}>
            <Textbox.InputWrapper
              className={`input-secondary ${styles.firstFieldInput}`}
              hasError={!!nameError}>
              <Textbox.Input
                id={inputId}
                value={name}
                placeholder={isEnum ? t("empty.values.placeholder") : t("empty.placeholder")}
                aria-label={isEnum ? t("empty.values.label") : t("empty.label")}
                aria-invalid={!!nameError}
                aria-describedby={nameError ? errorId : undefined}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  setName(event.target.value);
                  setNameError("");
                }}
              />
            </Textbox.InputWrapper>
            <button type="submit" className="cta-button medium-button" disabled={!name.trim()}>
              <Plus size={14} aria-hidden="true" />
              {isEnum ? t("values.add") : t("fields.add")}
            </button>
          </div>
          {nameError && (
            <p id={errorId} className={styles.error}>
              {nameError}
            </p>
          )}
        </form>
      )}

      {!readOnly && !isEnum && (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondaryAction}
            onClick={() => setImportOpen(true)}>
            <FileJson size={13} aria-hidden="true" />
            {t("empty.import.button")}
          </button>
          {sources.length > 0 && (
            <CopyFieldsMenu
              sources={sources}
              onPick={(source) => onAddFields(copyFields(source))}
            />
          )}
        </div>
      )}

      {!readOnly && starters.length > 0 && (
        <div className={styles.starters} role="group" aria-label={t("empty.startFrom")}>
          <span className={styles.startersLabel}>{t("empty.startFrom")}</span>
          {starters.map((starter) => (
            <button
              key={starter.id}
              type="button"
              className={styles.starterChip}
              title={t("empty.startFromHint", { name: starter.name })}
              aria-label={t("empty.startFromHint", { name: starter.name })}
              onClick={() => onAddBase(starter.id)}>
              {starter.name}
            </button>
          ))}
        </div>
      )}

      {isImportOpen && (
        <ImportJsonDialog
          existingNames={[]}
          typeOptions={typeOptions}
          onClose={() => setImportOpen(false)}
          onImport={(fields) => {
            setImportOpen(false);
            onAddFields(fields);
          }}
        />
      )}
    </section>
  );
}
