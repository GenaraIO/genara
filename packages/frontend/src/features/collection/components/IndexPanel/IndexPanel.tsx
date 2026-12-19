"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Checkbox, Select, Textbox, type SelectOption } from "@/components/ui";
import { errorText, useT, type ErrorCode } from "@/i18n";
import { INDEX_KINDS, type CollectionField, type CollectionIndex, type IndexKey, type IndexKind } from "@core/schemas/collection";
import { daysToSeconds, defaultIndexName, flattenFields, hasChildren, type IndexRow } from "../../model";
import styles from "../shared/Panel.module.scss";

type Props = { fields: CollectionField[]; existing: IndexRow[]; onSave: (index: CollectionIndex) => void; onCancel: () => void };

function indexIssue(keys: IndexKey[], kind: IndexKind, days: number, dateFields: Set<string>, existing: IndexRow[]): ErrorCode | null {
  if (keys.length === 0) return "ERR_CLIENT_COLLECTION_INDEX_FIELDS";
  if (kind === "ttl" && (keys.length !== 1 || !dateFields.has(keys[0]!.field) || days < 1)) return "ERR_CLIENT_COLLECTION_INDEX_TTL";
  const signature = keys.map((key) => key.field).join(",");
  if (existing.some((row) => row.keys.map((key) => key.field).join(",") === signature)) return "ERR_CLIENT_COLLECTION_INDEX_DUPLICATE";
  return null;
}

export default function IndexPanel({ fields, existing, onSave, onCancel }: Props) {
  const t = useT("collection");
  const [keys, setKeys] = useState<IndexKey[]>([]);
  const [kind, setKind] = useState<IndexKind>("normal");
  const [days, setDays] = useState(30);
  const [partial, setPartial] = useState(false);
  const [error, setError] = useState<string>();

  const rows = flattenFields(fields).filter((row) => !hasChildren(row.field));
  const dateFields = new Set(rows.filter((row) => row.field.type === "date").map((row) => row.path.join(".")));
  const used = new Set(keys.map((key) => key.field));
  const options: SelectOption[] = rows
    .map((row) => ({ value: row.path.join("."), label: row.path.join("."), hint: row.field.type }))
    .filter((option) => !used.has(option.value));

  const setDirection = (field: string, direction: 1 | -1) => setKeys((current) => current.map((key) => (key.field === field ? { ...key, direction } : key)));

  const save = () => {
    const issue = indexIssue(keys, kind, days, dateFields, existing);
    if (issue) return setError(errorText(issue));
    onSave({
      name: defaultIndexName(keys, kind),
      keys,
      kind,
      ...(kind === "ttl" ? { expireAfterSeconds: daysToSeconds(days) } : {}),
      ...(partial ? { partial: true } : {}),
    });
  };

  return (
    <aside className={styles.panel} aria-label={t("index.new")}>
      <h3 className={styles.title}>{t("index.new")}</h3>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>{t("index.fields")}</legend>
        {keys.map((key) => (
          <div key={key.field} className={styles.chips}>
            <span className={styles.chip}>
              {key.field}
              <button type="button" className={styles.chipRemove} aria-label={t("index.removeKey", { field: key.field })} onClick={() => setKeys(keys.filter((entry) => entry !== key))}>
                <X size={11} />
              </button>
            </span>
            {kind !== "text" && (
              <button
                type="button"
                className="secondary-button small-button"
                aria-label={t(key.direction === 1 ? "index.ascending" : "index.descending", { field: key.field })}
                onClick={() => setDirection(key.field, key.direction === 1 ? -1 : 1)}>
                {key.direction === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                {key.direction === 1 ? t("index.asc") : t("index.desc")}
              </button>
            )}
          </div>
        ))}
        <Select.Root>
          <Select.Input
            ariaLabel={t("index.addField")}
            placeholder={t("index.fieldPlaceholder")}
            value=""
            options={options}
            onValueChange={(field) => field && setKeys([...keys, { field, direction: 1 }])}>
            <Select.Search placeholder={t("index.searchFields")} />
            <Select.Options />
          </Select.Input>
        </Select.Root>
      </fieldset>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>{t("index.kind")}</legend>
        <div className={styles.choices}>
          {INDEX_KINDS.map((entry) => (
            <button key={entry} type="button" aria-pressed={kind === entry} className={kind === entry ? styles.choiceActive : styles.choice} onClick={() => setKind(entry)}>
              <span className={styles.choiceName}>{t(`index.kind.${entry}`)}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {kind === "ttl" && (
        <Textbox.Root label={t("index.ttlDays")}>
          <Textbox.InputWrapper className="input-secondary">
            <Textbox.Input inputMode="numeric" value={String(days)} onChange={(e) => setDays(Number.parseInt(e.target.value, 10) || 0)} />
          </Textbox.InputWrapper>
          <Textbox.Helper>{t("index.ttlHelper")}</Textbox.Helper>
        </Textbox.Root>
      )}

      <Checkbox>
        <Checkbox.Input checked={partial} onChange={(e) => setPartial(e.target.checked)} />
        <Checkbox.Indicator />
        <Checkbox.Label>{t("index.partial")}</Checkbox.Label>
      </Checkbox>

      {error && <p className={styles.error}>{error}</p>}

      <div className={styles.actions}>
        <button type="button" className="secondary-button medium-button" onClick={onCancel}>
          {t("cancel")}
        </button>
        <button type="button" className="cta-button medium-button" onClick={save}>
          {t("index.add")}
        </button>
      </div>
    </aside>
  );
}
