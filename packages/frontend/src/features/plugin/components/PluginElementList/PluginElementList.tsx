"use client";

import { Checkbox } from "@/components/ui";
import type { ListedElement, ListedType } from "../../elements";
import PluginBulkActions from "../PluginBulkActions/PluginBulkActions";
import { useT } from "@/i18n";
import styles from "./PluginElementList.module.scss";

interface Props {
  type: ListedType;
  elements: ListedElement[];
  selected: string[];
  storedSelection: string[];
  // Why an element cannot be ticked, by its id.
  blocked: ReadonlyMap<string, string>;
  // What the plugin does with an element of this type, in its own words.
  description?: string;
  disabled?: boolean;
  onChange: (ids: string[]) => void;
}

const sameIds = (left: string[], right: string[]): boolean => left.length === right.length && left.every((id) => right.includes(id));

export default function PluginElementList({ type, elements, selected, storedSelection, blocked, description, disabled = false, onChange }: Props) {
  const t = useT("plugin");
  const free = elements.filter(({ id }) => !blocked.has(id)).map(({ id }) => id);
  const isAll = elements.length > 0 && elements.every(({ id }) => selected.includes(id));
  const hasAllFree = free.every((id) => selected.includes(id));
  const toggle = (elementId: string) => onChange(selected.includes(elementId) ? selected.filter((id) => id !== elementId) : free.filter((id) => id === elementId || selected.includes(id)));

  return (
    <section className={styles.section}>
      <div className={styles.header}>
        <p className={styles.title}>{t(`elements.${type}.title`)}</p>
        {description && <p className={styles.subtitle}>{description}</p>}
        <p className={styles.subtitle}>{t(`elements.${type}.hint`)}</p>
      </div>

      {elements.length === 0 ? (
        <p className={styles.empty}>{t(`elements.${type}.empty`)}</p>
      ) : (
        <>
          <PluginBulkActions
            disabled={disabled}
            canReset={!sameIds(selected, storedSelection)}
            onEnableAll={() => onChange(free)}
            onDisableAll={() => onChange([])}
            onReset={() => onChange([...storedSelection])}
          />

          <div className={styles.list}>
            <label className={`${styles.row} ${styles.allRow} ${isAll ? styles.rowActive : ""}`}>
              <Checkbox className={styles.checkbox}>
                <Checkbox.Input
                  checked={isAll}
                  // Half the elements selected is neither on nor off.
                  ref={(input) => {
                    if (input) input.indeterminate = !isAll && selected.length > 0;
                  }}
                  disabled={disabled || free.length === 0}
                  onChange={() => onChange(hasAllFree ? [] : free)}
                />
                <Checkbox.Indicator />
                <Checkbox.Label>{t(`elements.${type}.all`)}</Checkbox.Label>
              </Checkbox>
              <span className={styles.meta}>{t("elements.count", { selected: selected.length, total: elements.length })}</span>
            </label>

            {elements.map((element) => {
              const isChecked = selected.includes(element.id);
              const reason = isChecked ? undefined : blocked.get(element.id);
              const detail = reason ?? element.detail;
              return (
                <label key={element.id} className={`${styles.row} ${isChecked ? styles.rowActive : ""}`}>
                  <Checkbox className={styles.checkbox}>
                    <Checkbox.Input checked={isChecked} disabled={disabled || reason !== undefined} onChange={() => toggle(element.id)} />
                    <Checkbox.Indicator />
                    <Checkbox.Label>{element.name}</Checkbox.Label>
                  </Checkbox>
                  {detail && <code className={styles.meta}>{detail}</code>}
                </label>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
