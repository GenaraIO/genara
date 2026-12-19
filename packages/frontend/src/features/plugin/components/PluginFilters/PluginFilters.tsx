"use client";

import { useState } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { Checkbox, Switch, Tooltip } from "@/components/ui";
import { useT } from "@/i18n";
import {
  FACET_KEYS,
  hasFilter,
  type FacetFilter,
  type FacetKey,
  type FacetValue,
} from "../../facets";
import FacetMark from "./FacetMark";
import styles from "./PluginFilters.module.scss";

const VISIBLE_VALUES = 5;
const STACK_CHIPS = 5;

interface PluginFiltersProps {
  worksWith: boolean;
  onWorksWithChange: (worksWith: boolean) => void;
  /** The project's languages and frameworks, shown as chips under the switch. */
  stack: FacetFilter[];
  formatLabel: (filter: FacetFilter) => string;
  onEditStack: () => void;
  values: Record<FacetKey, FacetValue[]>;
  filters: FacetFilter[];
  onToggle: (filter: FacetFilter) => void;
  onClear: () => void;
}

function StackChips({
  stack,
  formatLabel,
}: {
  stack: FacetFilter[];
  formatLabel: (filter: FacetFilter) => string;
}) {
  const t = useT("plugin");
  const hidden = stack.slice(STACK_CHIPS);
  return (
    <ul className={styles.stack} aria-label={t("filters.stackLabel")}>
      {stack.slice(0, STACK_CHIPS).map((filter) => (
        <li key={`${filter.key}-${filter.id}`} className={styles.stackChip}>
          <FacetMark filter={filter} size={12} />
          <span className={styles.stackName} title={formatLabel(filter)}>
            {formatLabel(filter)}
          </span>
        </li>
      ))}
      {hidden.length > 0 && (
        <li>
          <Tooltip>
            <Tooltip.Trigger>
              <span className={styles.stackMore} tabIndex={0}>
                +{hidden.length}
              </span>
            </Tooltip.Trigger>
            <Tooltip.Content>{hidden.map(formatLabel).join(", ")}</Tooltip.Content>
          </Tooltip>
        </li>
      )}
    </ul>
  );
}

function FacetSection({
  facetKey,
  values,
  filters,
  onToggle,
}: {
  facetKey: FacetKey;
  values: FacetValue[];
  filters: FacetFilter[];
  onToggle: (filter: FacetFilter) => void;
}) {
  const t = useT("plugin");
  const [expanded, setExpanded] = useState(false);
  // Picked values stay visible even when they are past the first five.
  const shown = expanded
    ? values
    : values.filter((value, index) => index < VISIBLE_VALUES || hasFilter(filters, value));
  const hidden = values.length - shown.length;

  return (
    <section className={styles.section} aria-label={t(`facet.${facetKey}`)}>
      <h3 className={styles.sectionTitle}>{t(`facet.${facetKey}`)}</h3>
      {shown.map((value) => (
        <Checkbox key={value.id} className={styles.value}>
          <Checkbox.Input checked={hasFilter(filters, value)} onChange={() => onToggle(value)} />
          <Checkbox.Indicator />
          <Checkbox.Label className={styles.valueLabel}>
            <span className={styles.valueName}>
              <FacetMark filter={value} />
              <span className={styles.valueText} title={value.label}>
                {value.label}
              </span>
            </span>
            <span className={styles.count}>{value.count}</span>
          </Checkbox.Label>
        </Checkbox>
      ))}
      {(hidden > 0 || expanded) && values.length > VISIBLE_VALUES && (
        <button type="button" className={styles.more} onClick={() => setExpanded(!expanded)}>
          {expanded ? t("filters.less") : t("filters.more", { count: hidden })}
        </button>
      )}
    </section>
  );
}

/** The filter column: the project switch, then one checkbox list per key. */
export default function PluginFilters(props: PluginFiltersProps) {
  const t = useT("plugin");
  const [open, setOpen] = useState(false);
  const active = props.filters.length;

  return (
    <aside className={styles.filters} aria-label={t("filters.title")}>
      <div className={styles.header}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={open}
          onClick={() => setOpen(!open)}>
          <SlidersHorizontal size={14} aria-hidden="true" />
          {t("filters.title")}
          {active > 0 && <span className={styles.activeCount}>{active}</span>}
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={open ? styles.chevronOpen : styles.chevron}
          />
        </button>
        <h2 className={styles.title}>{t("filters.title")}</h2>
        <button type="button" className={styles.clear} onClick={props.onClear}>
          {t("filters.clear")}
        </button>
      </div>

      <div className={`${styles.body} ${open ? styles.bodyOpen : ""}`}>
        <div className={styles.worksWith}>
          <Switch
            checked={props.worksWith}
            onChange={(event) => props.onWorksWithChange(event.target.checked)}
            label={<span className={styles.worksWithTitle}>{t("filters.worksWith")}</span>}
          />
          {props.stack.length > 0 && (
            <StackChips stack={props.stack} formatLabel={props.formatLabel} />
          )}
          <p className={styles.stackSource}>
            {props.stack.length > 0 ? t("filters.stackSource") : t("filters.stackEmpty")}
            {" · "}
            <button type="button" className={styles.stackEdit} onClick={props.onEditStack}>
              {t("filters.stackEdit")}
            </button>
          </p>
        </div>

        {FACET_KEYS.filter((key) => props.values[key].length > 0).map((key) => (
          <FacetSection
            key={key}
            facetKey={key}
            values={props.values[key]}
            filters={props.filters}
            onToggle={props.onToggle}
          />
        ))}
      </div>
    </aside>
  );
}
