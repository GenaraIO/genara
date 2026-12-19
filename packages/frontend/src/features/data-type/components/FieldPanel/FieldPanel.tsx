"use client";

import { ChevronDown, ChevronUp, Eye, X } from "lucide-react";
import type { ConstraintFormat, ConstraintName } from "@genara-io/plugin-sdk/declaration";
import { Select, Switch, Tabs, Textbox, type SelectOption } from "@/components/ui";
import { useT } from "@/i18n";
import { dataTypeFieldSchema } from "@core/schemas/data-type";
import { fieldLimits } from "@/utils/validation";
import type { Field } from "../../types";
import type { ConstraintIssue } from "../DataTypeModal/dataTypePreview";
import PreviewTab, { type FieldPanelPreview } from "./PreviewTab";
import ValidationSection, { type FieldPanelRuleSets } from "./ValidationSection";
import styles from "./FieldPanel.module.scss";

export type { FieldPanelPreview } from "./PreviewTab";
export type { FieldPanelRuleSets, NewRuleSet } from "./ValidationSection";

const LIMITS = fieldLimits(dataTypeFieldSchema.shape);

export type FieldPanelTab = "field" | "preview";

export type FieldPanelProps = {
  variant: "side" | "bottom" | "screen";
  tab: FieldPanelTab;
  onTabChange: (tab: FieldPanelTab) => void;
  field: Field | null;
  // Zero-based position of the field in the list.
  index: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  onUpdate: (patch: Partial<Field>) => void;
  typeOptions: SelectOption[];
  applicableConstraints: ConstraintName[];
  /** The formats the field's type allows; absent means every format. */
  applicableFormats?: readonly ConstraintFormat[];
  constraintIssues: ConstraintIssue[];
  errors?: Record<string, string>;
  isEnum?: boolean;
  readOnly?: boolean;
  onClose?: () => void;
  preview: FieldPanelPreview;
  ruleSets?: FieldPanelRuleSets;
};

type FieldHeadingProps = Pick<FieldPanelProps, "index" | "total" | "onPrev" | "onNext"> & {
  field: Field;
  typeLabel: string;
  isEnum: boolean;
};

function FieldHeading({
  field,
  typeLabel,
  isEnum,
  index,
  total,
  onPrev,
  onNext,
}: FieldHeadingProps) {
  const t = useT("dataTypeFields");
  const name = field.name.trim() || t("row.unnamed");
  return (
    <div className={styles.heading}>
      <span className={styles.headingName} title={name}>
        {name}
      </span>
      {!isEnum && (
        <span className={styles.typeChip}>
          {typeLabel}
          {field.isArray && <span className={styles.arrayMark}>[]</span>}
        </span>
      )}
      <span className={styles.position}>{t("panel.position", { index: index + 1, total })}</span>
      <span className={styles.stepper}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t("panel.previous")}
          disabled={index <= 0}
          onClick={onPrev}>
          <ChevronUp size={14} aria-hidden />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t("panel.next")}
          disabled={index >= total - 1}
          onClick={onNext}>
          <ChevronDown size={14} aria-hidden />
        </button>
      </span>
    </div>
  );
}

type FieldFormProps = Pick<
  FieldPanelProps,
  | "variant"
  | "onUpdate"
  | "typeOptions"
  | "applicableConstraints"
  | "applicableFormats"
  | "constraintIssues"
  | "errors"
  | "ruleSets"
> & { field: Field; typeLabel: string; isEnum: boolean; readOnly: boolean };

function FieldForm({
  variant,
  field,
  typeLabel,
  onUpdate,
  typeOptions,
  applicableConstraints,
  applicableFormats,
  constraintIssues,
  errors,
  isEnum,
  readOnly,
  ruleSets,
}: FieldFormProps) {
  const t = useT("dataTypeFields");
  const isScreen = variant === "screen";

  return (
    <div className={styles.form}>
      {isScreen && (
        <div className={isEnum ? styles.identityEnum : styles.identity}>
          <Textbox.Root label={t("panel.name")} errorText={errors?.name}>
            <Textbox.InputWrapper hasError={!!errors?.name}>
              <Textbox.Input
                value={field.name}
                onChange={(event) => onUpdate({ name: event.target.value })}
                placeholder={isEnum ? t("row.valuePlaceholder") : t("row.namePlaceholder")}
                aria-invalid={!!errors?.name}
                disabled={readOnly}
              />
            </Textbox.InputWrapper>
            <Textbox.Counter limit={LIMITS.name} />
          </Textbox.Root>
          {!isEnum && (
            <div>
              <Select label={t("panel.type")} errorText={errors?.type}>
                <Select.Input
                  id={`dt-panel-type-${field.id}`}
                  value={field.type}
                  onValueChange={(value) => onUpdate({ type: value })}
                  options={typeOptions}
                  placeholder={t("row.selectType")}
                  hasError={!!errors?.type}
                  disabled={readOnly}>
                  <Select.Search placeholder={t("row.searchTypes")}>
                    <Select.Counter />
                  </Select.Search>
                  <Select.Options />
                </Select.Input>
              </Select>
            </div>
          )}
        </div>
      )}

      {!isEnum && isScreen && (
        <div className={styles.flags}>
          <div className={styles.flag}>
            <span className={styles.flagText}>
              <span className={styles.flagTitle}>{t("panel.required")}</span>
              <span className={styles.flagHint}>{t("panel.requiredHint")}</span>
            </span>
            <Switch
              role="switch"
              aria-label={t("panel.required")}
              checked={field.isRequired}
              onChange={(event) => onUpdate({ isRequired: event.target.checked })}
              disabled={readOnly}
            />
          </div>
          <div className={styles.flag}>
            <span className={styles.flagText}>
              <span className={styles.flagTitle}>{t("panel.array")}</span>
              <span className={styles.flagHint}>{t("panel.arrayHint")}</span>
            </span>
            <Switch
              role="switch"
              aria-label={t("panel.array")}
              checked={field.isArray}
              onChange={(event) => onUpdate({ isArray: event.target.checked })}
              disabled={readOnly}
            />
          </div>
          <div className={styles.flag}>
            <span className={styles.flagText}>
              <span className={styles.flagTitle}>{t("panel.nullable")}</span>
              <span className={styles.flagHint}>{t("panel.nullableHint")}</span>
            </span>
            <Switch
              role="switch"
              aria-label={t("panel.nullable")}
              checked={field.isNullable === true}
              onChange={(event) => onUpdate({ isNullable: event.target.checked })}
              disabled={readOnly}
            />
          </div>
        </div>
      )}

      <Textbox.Root label={t("panel.description")} errorText={errors?.description}>
        <Textbox.InputWrapper hasError={!!errors?.description}>
          <Textbox.Input
            value={field.description ?? ""}
            onChange={(event) => onUpdate({ description: event.target.value })}
            placeholder={readOnly ? undefined : t("panel.descriptionPlaceholder")}
            disabled={readOnly}
          />
        </Textbox.InputWrapper>
        <Textbox.Counter limit={LIMITS.description} />
      </Textbox.Root>

      {!isEnum && (
        <ValidationSection
          key={field.id}
          fieldId={field.id}
          fieldName={field.name}
          fieldType={field.type}
          constraints={field.constraints}
          ruleSetId={field.ruleSetId}
          ruleSets={ruleSets}
          typeLabel={typeLabel}
          applicable={applicableConstraints}
          formats={applicableFormats}
          issues={constraintIssues}
          error={errors?.constraints}
          ruleSetError={errors?.ruleSetId}
          readOnly={readOnly}
          onChange={(constraints) => onUpdate({ constraints })}
          onRuleSetChange={onUpdate}
        />
      )}
    </div>
  );
}

export default function FieldPanel({
  variant,
  tab,
  onTabChange,
  field,
  index,
  total,
  onPrev,
  onNext,
  onUpdate,
  typeOptions,
  applicableConstraints,
  applicableFormats,
  constraintIssues,
  errors,
  isEnum = false,
  readOnly = false,
  onClose,
  preview,
  ruleSets,
}: FieldPanelProps) {
  const t = useT("dataTypeFields");
  const typeLabel = field
    ? (typeOptions.find((option) => option.value === field.type)?.label ?? field.type)
    : "";
  const heading =
    field && variant !== "screen" ? (
      <FieldHeading
        field={field}
        typeLabel={typeLabel}
        isEnum={isEnum}
        index={index}
        total={total}
        onPrev={onPrev}
        onNext={onNext}
      />
    ) : null;

  return (
    <section className={`${styles.panel} ${styles[variant]}`} aria-label={t("panel.label")}>
      <Tabs
        value={tab}
        onValueChange={(value) => onTabChange(value === "preview" ? "preview" : "field")}
        className={styles.tabs}>
        <div className={styles.head}>
          {variant === "bottom" && heading}
          <Tabs.List label={t("panel.tabs")} className={styles.tabList}>
            <Tabs.Tab value="field" className={styles.tab}>
              {t("panel.field")}
            </Tabs.Tab>
            <Tabs.Tab value="preview" className={styles.tab}>
              <Eye size={13} aria-hidden />
              {t("panel.preview")}
            </Tabs.Tab>
          </Tabs.List>
          {onClose && variant !== "screen" && (
            <button
              type="button"
              className={styles.iconButton}
              aria-label={t("panel.close")}
              onClick={onClose}>
              <X size={16} aria-hidden />
            </button>
          )}
        </div>

        <Tabs.Panel value="field" className={styles.body}>
          {variant === "side" && heading}
          {field ? (
            <FieldForm
              variant={variant}
              field={field}
              typeLabel={typeLabel}
              onUpdate={onUpdate}
              typeOptions={typeOptions}
              applicableConstraints={applicableConstraints}
              applicableFormats={applicableFormats}
              constraintIssues={constraintIssues}
              errors={errors}
              isEnum={isEnum}
              readOnly={readOnly}
              ruleSets={ruleSets}
            />
          ) : (
            <p className={styles.muted}>{t("panel.empty")}</p>
          )}
        </Tabs.Panel>

        <Tabs.Panel value="preview" className={styles.body}>
          <PreviewTab preview={preview} fieldName={field?.name ?? ""} />
        </Tabs.Panel>
      </Tabs>
    </section>
  );
}
