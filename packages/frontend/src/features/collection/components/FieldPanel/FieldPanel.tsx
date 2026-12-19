"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { Checkbox, Select, Textbox, type SelectOption } from "@/components/ui";
import { EnumValuesDialog, listEnumBsonTypes, listEnumMembers } from "@/features/enum";
import { errorText, useT } from "@/i18n";
import { BSON_TYPES, type BsonType, type CollectionField } from "@core/schemas/collection";
import type { EnumResponse } from "@core/schemas/enum";
import { MONGOOSE_TYPE, REFERENCE_TYPES, cleanField, fieldIssue, getValueType, hasChildren } from "../../model";
import styles from "../shared/Panel.module.scss";

type Props = {
  field: CollectionField | null;
  parentPath: string[];
  siblings: CollectionField[];
  referenceOptions: (type: BsonType) => SelectOption[];
  enums?: EnumResponse[];
  documentsNote?: string;
  onSave: (field: CollectionField, previousName: string | null) => void;
  onDelete?: () => void;
  onCancel: () => void;
};

const EMPTY: CollectionField = { name: "", type: "string" };
const NO_ENUMS: EnumResponse[] = [];

/** The patch that drops an enum the field no longer fits, e.g. after its type changed. */
function dropMisfitEnum(field: CollectionField, enums: EnumResponse[]): Partial<CollectionField> {
  const target = enums.find((each) => each.id === field.enumId);
  if (field.enumId === undefined || (target && listEnumBsonTypes(target.kind).includes(getValueType(field)))) return {};
  return { enumId: undefined, enumValues: undefined };
}

const referenceValue = (field: CollectionField) => (field.reference ? `${field.reference.kind}:${field.reference.targetId}` : "");

function parseReference(value: string): CollectionField["reference"] {
  const [kind, targetId] = value.split(":");
  if (!targetId || (kind !== "collection" && kind !== "table")) return undefined;
  return { kind, targetId };
}

export default function FieldPanel({ field, parentPath, siblings, referenceOptions, enums = NO_ENUMS, documentsNote, onSave, onDelete, onCancel }: Props) {
  const t = useT("collection");
  const itemOptions: SelectOption[] = BSON_TYPES.filter((type) => type !== "array").map((type) => ({ value: type, label: type, hint: MONGOOSE_TYPE[type] }));
  const [draft, setDraft] = useState<CollectionField>(field ?? EMPTY);
  const [enumValue, setEnumValue] = useState("");
  const [nameError, setNameError] = useState<string>();
  const change = (patch: Partial<CollectionField>) => setDraft((current) => ({ ...current, ...patch }));
  const valueType = getValueType(draft);
  const target = draft.enumId === undefined ? undefined : enums.find((each) => each.id === draft.enumId);
  const fitting = enums.filter((each) => listEnumBsonTypes(each.kind).includes(valueType));
  const offersEnums = fitting.length > 0 || draft.enumId !== undefined;
  const enumOptions: SelectOption[] = [
    { value: "", label: t("field.noEnum") },
    ...fitting.map((each) => ({ value: each.id, label: each.name, group: t("field.enumsGroup") })),
    ...(draft.enumId !== undefined && !target ? [{ value: draft.enumId, label: t("field.enumUnknown"), group: t("field.enumsGroup") }] : []),
  ];
  const changeShape = (patch: Partial<CollectionField>) => change({ ...patch, ...dropMisfitEnum({ ...draft, ...patch }, enums) });
  const toggleMember = (value: string | number, on: boolean) => {
    const kept = (draft.enumValues ?? []).filter((each) => each !== value);
    const next = target ? target.members.map((member) => member.value).filter((each) => each === value ? on : kept.includes(each)) : kept;
    change({ enumValues: next.length > 0 ? next : undefined });
  };
  const references = REFERENCE_TYPES.includes(valueType) ? referenceOptions(valueType) : [];

  const addEnumValue = () => {
    const value = enumValue.trim();
    if (value && !draft.enum?.includes(value)) change({ enum: [...(draft.enum ?? []), value] });
    setEnumValue("");
  };

  const save = () => {
    const issue = fieldIssue(draft.name, siblings, field?.name ?? null);
    if (issue) return setNameError(errorText(issue));
    onSave(cleanField(draft), field?.name ?? null);
  };

  return (
    <aside className={styles.panel} aria-label={field ? t("field.label", { name: field.name }) : t("field.new")}>
      <h3 className={styles.title}>{field ? t("field.edit") : t("field.new")}</h3>
      {parentPath.length > 0 && <p className={styles.subtitle}>{t("field.inside", { path: parentPath.join(".") })}</p>}

      <Textbox.Root label={t("name")} errorText={nameError}>
        <Textbox.InputWrapper className="input-secondary" hasError={!!nameError}>
          <Textbox.Input value={draft.name} placeholder={t("field.placeholder")} autoFocus onChange={(e) => change({ name: e.target.value })} />
        </Textbox.InputWrapper>
        <Textbox.Helper>{t("field.nameHelper")}</Textbox.Helper>
      </Textbox.Root>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>{t("field.type")}</legend>
        <div className={styles.choices}>
          {BSON_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={draft.type === type}
              className={draft.type === type ? styles.choiceActive : styles.choice}
              onClick={() => changeShape({ type, fields: hasChildren({ type, items: draft.items }) ? (draft.fields ?? []) : undefined })}>
              <span className={styles.choiceName}>{type}</span>
              <span className={styles.choiceHint}>{MONGOOSE_TYPE[type]}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {draft.type === "array" && (
        <Select.Root label={t("field.items")}>
          <Select.Input value={draft.items ?? "string"} options={itemOptions} onValueChange={(value) => changeShape({ items: value as BsonType })} />
        </Select.Root>
      )}

      {references.length > 0 && (
        <Select.Root label={t("field.pointsAt")} isOptionalLabel>
          <Select.Input
            value={referenceValue(draft)}
            placeholder={t("field.noReference")}
            options={[{ value: "", label: t("field.noReference") }, ...references]}
            onValueChange={(value) => change({ reference: parseReference(value) })}>
            <Select.Search placeholder={t("field.searchTargets")} />
            <Select.Options />
          </Select.Input>
        </Select.Root>
      )}

      {offersEnums && (
        <>
          <Select.Root label={t("field.enum")} isOptionalLabel>
            <Select.Input
              value={draft.enumId ?? ""}
              options={enumOptions}
              onValueChange={(value) => change({ enumId: value || undefined, enumValues: undefined, enum: undefined })}
            />
          </Select.Root>
          {target && (
            <fieldset className={styles.group}>
              <legend className={styles.legend}>{t("field.enumMembers")}</legend>
              <EnumValuesDialog target={target} members={listEnumMembers(target, draft.enumValues)} limit={6} />
              <p className={styles.note}>{t("field.enumMembersHint")}</p>
              {target.members.map((member) => (
                <Checkbox key={String(member.value)}>
                  <Checkbox.Input checked={draft.enumValues?.includes(member.value) ?? false} onChange={(e) => toggleMember(member.value, e.target.checked)} />
                  <Checkbox.Indicator />
                  <Checkbox.Label>{target.kind === "number" ? `${member.name} (${member.value})` : member.name}</Checkbox.Label>
                </Checkbox>
              ))}
            </fieldset>
          )}
        </>
      )}

      {draft.type === "string" && draft.enumId === undefined && (
        <fieldset className={styles.group}>
          <legend className={styles.legend}>{t("field.allowed")}</legend>
          {(draft.enum?.length ?? 0) > 0 && (
            <div className={styles.chips}>
              {draft.enum!.map((value) => (
                <span key={value} className={styles.chip}>
                  {value}
                  <button
                    type="button"
                    className={styles.chipRemove}
                    aria-label={t("field.removeValue", { value })}
                    onClick={() => change({ enum: draft.enum!.filter((entry) => entry !== value) })}>
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className={styles.inline}>
            <Textbox.Root>
              <Textbox.InputWrapper className="input-secondary">
                <Textbox.Input
                  aria-label={t("field.newValue")}
                  placeholder={t("field.anyValue")}
                  value={enumValue}
                  onChange={(e) => setEnumValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    addEnumValue();
                  }}
                />
              </Textbox.InputWrapper>
            </Textbox.Root>
            <button type="button" className="secondary-button medium-button" onClick={addEnumValue} disabled={!enumValue.trim()}>
              {t("field.add")}
            </button>
          </div>
        </fieldset>
      )}

      {!hasChildren(draft) && (
        <Textbox.Root label={t("field.default")} isOptionalLabel>
          <Textbox.InputWrapper className="input-secondary">
            <Textbox.Input value={draft.default ?? ""} onChange={(e) => change({ default: e.target.value })} />
          </Textbox.InputWrapper>
        </Textbox.Root>
      )}

      {(draft.type === "string" || draft.type === "array") && (
        <Textbox.Root label={draft.type === "string" ? t("field.maxLength") : t("field.maxItems")} isOptionalLabel>
          <Textbox.InputWrapper className="input-secondary">
            <Textbox.Input
              inputMode="numeric"
              value={draft.max?.toString() ?? ""}
              onChange={(e) => {
                const max = Number.parseInt(e.target.value, 10);
                change({ max: Number.isNaN(max) || max < 1 ? undefined : max });
              }}
            />
          </Textbox.InputWrapper>
        </Textbox.Root>
      )}

      <div className={styles.switches}>
        <Checkbox>
          <Checkbox.Input checked={!draft.optional} onChange={(e) => change({ optional: !e.target.checked })} />
          <Checkbox.Indicator />
          <Checkbox.Label>{t("field.required")}</Checkbox.Label>
        </Checkbox>
        {!hasChildren(draft) && draft.type !== "array" && (
          <Checkbox>
            <Checkbox.Input checked={!!draft.unique} onChange={(e) => change({ unique: e.target.checked })} />
            <Checkbox.Indicator />
            <Checkbox.Label>{t("field.unique")}</Checkbox.Label>
          </Checkbox>
        )}
      </div>

      {documentsNote && !draft.optional && !field && <p className={styles.note}>{documentsNote}</p>}

      <div className={styles.actions}>
        {onDelete && (
          <button type="button" className={styles.danger} onClick={onDelete}>
            {t("field.remove")}
          </button>
        )}
        <span className={styles.spacer} />
        <button type="button" className="secondary-button medium-button" onClick={onCancel}>
          {t("cancel")}
        </button>
        <button type="button" className="cta-button medium-button" onClick={save} disabled={!draft.name.trim()}>
          {field ? t("field.save") : t("field.addField")}
        </button>
      </div>
    </aside>
  );
}
