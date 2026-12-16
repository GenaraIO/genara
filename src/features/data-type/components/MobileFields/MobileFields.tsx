"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import type { SelectOption } from "@/components/ui";
import { useT } from "@/i18n";
import type { Field } from "../../types";
import { countEffectiveRules, EMPTY_RULE_SETS, type RuleSetLookup } from "../../ruleSets";
import styles from "./MobileFields.module.scss";

interface MobileFieldsRootProps {
  children: ReactNode;
}

const MobileFieldsRoot = ({ children }: MobileFieldsRootProps) => (
  <div className={styles.root}>{children}</div>
);

interface TypeDetailsProps {
  description: string;
  styleLabel: string;
  baseCount: number;
  /** The editable basics; shown once the card is opened. */
  children: ReactNode;
}

const MobileFieldsDetails = ({ description, styleLabel, baseCount, children }: TypeDetailsProps) => {
  const t = useT("dataType");
  const [open, setOpen] = useState(false);
  const summary =
    baseCount > 0 ? t("details.summary", { style: styleLabel, count: baseCount }) : styleLabel;

  return (
    <section className={styles.details}>
      <button
        type="button"
        className={styles.detailsToggle}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}>
        <span className={styles.detailsText}>
          <span className={styles.detailsTitle}>{t("details.title")}</span>
          {description && (
            <span className={styles.detailsDescription} title={description}>
              {description}
            </span>
          )}
          <span className={styles.detailsSummary}>{summary}</span>
        </span>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>
      {open && <div className={styles.detailsBody}>{children}</div>}
    </section>
  );
};
MobileFieldsDetails.displayName = "MobileFields.Details";

interface FieldCardsProps {
  fields: Field[];
  typeOptions: SelectOption[];
  selectedFieldId: string | null;
  errorsByFieldId?: Record<string, Record<string, string>>;
  // The rule count takes in each field's set.
  ruleSets?: RuleSetLookup;
  onOpen: (id: string) => void;
  onAdd: () => void;
  isEnum?: boolean;
  readOnly?: boolean;
}

const MobileFieldsCards = ({
  fields,
  typeOptions,
  selectedFieldId,
  errorsByFieldId,
  ruleSets = EMPTY_RULE_SETS,
  onOpen,
  onAdd,
  isEnum = false,
  readOnly = false,
}: FieldCardsProps) => {
  const t = useT("dataType");
  const typeLabels = new Map(typeOptions.map((option) => [option.value, option.label]));

  return (
    <>
      <ul className={styles.cards}>
        {fields.map((field) => {
          const hasError = !!errorsByFieldId?.[field.id];
          const rules = countEffectiveRules(field, ruleSets);
          const name = field.name.trim() || t("mobile.unnamed");
          return (
            <li key={field.id} className={styles.cardItem}>
              <button
                type="button"
                className={[
                  styles.card,
                  field.id === selectedFieldId ? styles.cardSelected : "",
                  hasError ? styles.cardError : "",
                ].join(" ")}
                aria-label={t("mobile.openField", { name })}
                onClick={() => onOpen(field.id)}>
                <span className={styles.cardBody}>
                  <span className={styles.cardHead}>
                    <span className={styles.cardName} title={name}>
                      {name}
                    </span>
                    {!isEnum && (
                      <span className={styles.typeChip}>{typeLabels.get(field.type) ?? field.type}</span>
                    )}
                  </span>
                  {field.description && (
                    <span className={styles.cardDescription} title={field.description}>
                      {field.description}
                    </span>
                  )}
                  {!isEnum && (
                    <span className={styles.cardFlags}>
                      <span className={styles.pill}>
                        {field.isRequired ? t("field.required") : t("mobile.optional")}
                      </span>
                      {field.isArray && <span className={styles.pill}>{t("field.array")}</span>}
                      {rules > 0 && (
                        <span className={styles.ruleCount}>{t("mobile.rules", { count: rules })}</span>
                      )}
                    </span>
                  )}
                </span>
                <ChevronRight size={14} className={styles.cardChevron} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {!readOnly && (
        <button type="button" className={styles.addButton} onClick={onAdd}>
          <Plus size={14} />
          {isEnum ? t("values.add") : t("fields.add")}
        </button>
      )}
    </>
  );
};
MobileFieldsCards.displayName = "MobileFields.Cards";

/** The type screen of the editor on a phone: a folded details card and one card per field (E4-M1). */
const MobileFields = Object.assign(MobileFieldsRoot, {
  Details: MobileFieldsDetails,
  Cards: MobileFieldsCards,
});

export default MobileFields;
