"use client";

import type { ReactNode, RefObject } from "react";
import { Search, TextSearch } from "lucide-react";
import { TokenSearch } from "@/components/ui";
import { useT } from "@/i18n";
import {
  FACET_KEYS,
  filterFacetValues,
  formatSearchExample,
  hasFilter,
  parseSearchQuery,
  pickSearchExamples,
  type FacetFilter,
  type FacetKey,
  type FacetValue,
} from "../../facets";
import FacetMark from "../PluginFilters/FacetMark";
import styles from "./PluginSearch.module.scss";

const VALUES_PER_KEY = 5;
const VALUES_FOR_ONE_KEY = 10;
const EXAMPLES = 3;

type Option =
  | { kind: "key"; key: FacetKey }
  | { kind: "value"; value: FacetValue }
  | { kind: "text"; term: string };

type Group = { id: string; label: string; options: Option[] };

interface PluginSearchProps {
  inputRef: RefObject<HTMLInputElement | null>;
  text: string;
  onTextChange: (text: string) => void;
  filters: FacetFilter[];
  onFiltersChange: (filters: FacetFilter[]) => void;
  /** Every value a filter can take here, the most common first. */
  values: Record<FacetKey, FacetValue[]>;
  /** The label of a picked filter, also when no plugin in view has it any more. */
  formatLabel: (filter: FacetFilter) => string;
  placeholder: string;
}

const joinText = (...parts: string[]) => parts.filter((part) => part !== "").join(" ");

/** The search field: free text plus `#key:value` filters that turn into tokens, with a tip and examples below. */
export default function PluginSearch(props: PluginSearchProps) {
  const t = useT("plugin");
  const query = parseSearchQuery(props.text);
  const hash = query.hash;

  const pickValues = (key: FacetKey, term: string, limit: number) =>
    filterFacetValues(props.values[key], term)
      .filter((value) => !hasFilter(props.filters, value))
      .slice(0, limit)
      .map((value): Option => ({ kind: "value", value }));

  const groups: Group[] = [];
  if (hash?.key) {
    groups.push({
      id: hash.key,
      label: t(`facet.${hash.key}`),
      options: pickValues(hash.key, hash.term, VALUES_FOR_ONE_KEY),
    });
  } else if (hash) {
    const keys = FACET_KEYS.filter(
      (key) => key.startsWith(hash.term) && props.values[key].length > 0,
    );
    if (keys.length > 0) {
      groups.push({
        id: "keys",
        label: t("search.filterBy"),
        options: keys.map((key) => ({ kind: "key", key })),
      });
    }
    if (hash.term !== "") {
      for (const key of FACET_KEYS)
        groups.push({
          id: key,
          label: t(`facet.${key}`),
          options: pickValues(key, hash.term, VALUES_PER_KEY),
        });
      groups.push({
        id: "text",
        label: t("search.textGroup"),
        options: [{ kind: "text", term: hash.term }],
      });
    }
  }
  const visible = groups.filter((group) => group.options.length > 0);
  const starts = visible.map((_, at) =>
    visible.slice(0, at).reduce((sum, group) => sum + group.options.length, 0),
  );
  const count = visible.reduce((sum, group) => sum + group.options.length, 0);

  const select = (option: Option) => {
    if (option.kind === "key") {
      props.onTextChange(joinText(query.text, `#${option.key}:`));
    } else if (option.kind === "value") {
      props.onFiltersChange([...props.filters, { key: option.value.key, id: option.value.id }]);
      props.onTextChange(query.text);
    } else {
      props.onTextChange(joinText(query.text, option.term));
    }
    props.inputRef.current?.focus();
  };

  const renderOption = (option: Option, index: number): ReactNode => {
    if (option.kind === "key") {
      const examples = props.values[option.key].slice(0, EXAMPLES).map((value) => value.label);
      const more = props.values[option.key].length > EXAMPLES ? " …" : "";
      return (
        <TokenSearch.Option
          key={`key-${option.key}`}
          index={index}
          onSelect={() => select(option)}
          label={<span className={styles.key}>#{option.key}</span>}
          hint={`${t(`facet.${option.key}`)} · ${examples.join(", ")}${more}`}
          aside={props.values[option.key].length}
        />
      );
    }
    if (option.kind === "value") {
      return (
        <TokenSearch.Option
          key={`${option.value.key}-${option.value.id}`}
          index={index}
          onSelect={() => select(option)}
          icon={<FacetMark filter={option.value} />}
          label={option.value.label}
          hint={<span className={styles.key}>#{option.value.key}</span>}
          aside={option.value.count}
        />
      );
    }
    return (
      <TokenSearch.Option
        key="text"
        index={index}
        onSelect={() => select(option)}
        icon={<TextSearch size={13} aria-hidden="true" />}
        label={t("search.text", { term: option.term })}
      />
    );
  };

  const examples = pickSearchExamples(props.values, props.filters);

  return (
    <div className={styles.search}>
      <TokenSearch optionCount={count}>
        <TokenSearch.Field>
          <Search size={15} aria-hidden="true" />
          {props.filters.map((filter) => {
            const label = props.formatLabel(filter);
            return (
              <TokenSearch.Token
                key={`${filter.key}-${filter.id}`}
                prefix={filter.key}
                removeLabel={t("search.removeToken", { label })}
                onRemove={() =>
                  props.onFiltersChange(props.filters.filter((item) => item !== filter))
                }>
                <FacetMark filter={filter} size={12} />
                {label}
              </TokenSearch.Token>
            );
          })}
          <TokenSearch.Input
            ref={props.inputRef}
            value={props.text}
            onChange={(event) => props.onTextChange(event.target.value)}
            onRemoveLast={() => props.onFiltersChange(props.filters.slice(0, -1))}
            placeholder={props.filters.length > 0 ? "" : props.placeholder}
            aria-label={t("ws.searchLabel")}
          />
          <kbd className={styles.shortcut}>/</kbd>
        </TokenSearch.Field>
        <TokenSearch.Menu>
          {visible.map((group, at) => (
            <TokenSearch.Group key={group.id} label={group.label}>
              {group.options.map((option, offset) => renderOption(option, starts[at]! + offset))}
            </TokenSearch.Group>
          ))}
          <TokenSearch.Hint>
            {hash?.key || hash?.term ? t("search.hintValues") : t("search.hintKeys")}
          </TokenSearch.Hint>
        </TokenSearch.Menu>
      </TokenSearch>
      <p className={styles.tip}>
        <span className={styles.tipMark} aria-hidden="true">
          #
        </span>
        {examples.length > 0 ? t("search.tipWithExamples") : t("search.tip")}
        {examples.map((value) => (
          <button
            key={`${value.key}-${value.id}`}
            type="button"
            className={styles.example}
            onClick={() =>
              props.onFiltersChange([...props.filters, { key: value.key, id: value.id }])
            }>
            {formatSearchExample(value)}
          </button>
        ))}
      </p>
    </div>
  );
}
