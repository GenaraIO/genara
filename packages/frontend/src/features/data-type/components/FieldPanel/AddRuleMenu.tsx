"use client";

import { Fragment, useState, type KeyboardEvent } from "react";
import { ListChecks, Plus, Search } from "lucide-react";
import type { ConstraintName, FieldConstraints } from "@genara-io/plugin-sdk/declaration";
import { ContextMenu, useContextMenuClose } from "@/components/ui";
import type { RuleSet } from "@/features/rule-set";
import { useT } from "@/i18n";
import { isRuleAdded, RULE_GROUPS, type RuleOption } from "./rules";
import styles from "./FieldPanel.module.scss";

export type AddRuleMenuRuleSets = {
  // The project's sets that fit this field's type, suggested ones first.
  sets: RuleSet[];
  currentId?: string | null;
  manageHref?: string;
  onPick: (ruleSetId: string) => void;
};

type AddRuleMenuProps = {
  options: RuleOption[];
  constraints: FieldConstraints;
  pending: ConstraintName[];
  typeLabel: string;
  onPick: (option: RuleOption) => void;
  ruleSets?: AddRuleMenuRuleSets;
};

const ENABLED_ITEM = '[role="menuitem"]:not([aria-disabled="true"])';

type RuleSetSectionProps = { ruleSets: AddRuleMenuRuleSets; needle: string };

function RuleSetSection({ ruleSets, needle }: RuleSetSectionProps) {
  const t = useT("dataTypeFields");
  const close = useContextMenuClose();
  const matches = ruleSets.sets.filter((set) => set.name.toLowerCase().includes(needle));
  if (matches.length === 0 && (needle || !ruleSets.manageHref)) return null;
  return (
    <>
      <ContextMenu.Label className={styles.menuGroup}>{t("ruleSet.menuGroup")}</ContextMenu.Label>
      {matches.map((set) => {
        const isCurrent = set.id === ruleSets.currentId;
        return (
          <ContextMenu.Item
            key={set.id}
            icon={<ListChecks size={13} aria-hidden />}
            disabled={isCurrent}
            trailing={
              isCurrent ? (
                <span className={styles.menuAdded}>{t("rules.added")}</span>
              ) : (
                <span className={styles.menuCount}>
                  {t("ruleSet.rules", { count: Object.keys(set.constraints).length })}
                </span>
              )
            }
            onClick={() => ruleSets.onPick(set.id)}>
            {set.name}
          </ContextMenu.Item>
        );
      })}
      {ruleSets.manageHref && (
        <a
          href={ruleSets.manageHref}
          target="_blank"
          rel="noopener noreferrer"
          role="menuitem"
          tabIndex={-1}
          className={styles.menuManage}
          aria-label={t("ruleSet.manageLabel")}
          onClick={close}>
          {t("ruleSet.menuManage")}
        </a>
      )}
      <ContextMenu.Separator />
    </>
  );
}

function AddRuleList({
  options,
  constraints,
  pending,
  typeLabel,
  onPick,
  ruleSets,
}: AddRuleMenuProps) {
  const t = useT("dataTypeFields");
  const close = useContextMenuClose();
  const [query, setQuery] = useState("");
  const labelOption = (option: RuleOption) =>
    option.format ? t(`format.${option.format}`) : t(`rule.${option.name}`);
  const needle = query.trim().toLowerCase();
  const matches = options.filter((option) => labelOption(option).toLowerCase().includes(needle));
  const free = matches.filter((option) => !isRuleAdded(option, constraints, pending));

  // The menu's own keys leave a search field alone, so it hands over to the list itself.
  const handleSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.currentTarget
        .closest('[role="menu"]')
        ?.querySelector<HTMLElement>(ENABLED_ITEM)
        ?.focus();
      return;
    }
    if (event.key === "Enter" && free.length === 1) {
      event.preventDefault();
      onPick(free[0]!);
      close();
    }
  };

  const renderList = () => {
    if (options.length === 0) return <p className={styles.menuNote}>{t("rules.none")}</p>;
    if (matches.length === 0)
      return <p className={styles.menuNote}>{t("rules.noSearchMatches")}</p>;
    return RULE_GROUPS.map((group) => {
      const items = matches.filter((option) => option.group === group);
      if (items.length === 0) return null;
      return (
        <Fragment key={group}>
          <ContextMenu.Label className={styles.menuGroup}>{t(`group.${group}`)}</ContextMenu.Label>
          {items.map((option) => {
            const added = isRuleAdded(option, constraints, pending);
            return (
              <ContextMenu.Item
                key={option.key}
                disabled={added}
                trailing={
                  added ? <span className={styles.menuAdded}>{t("rules.added")}</span> : undefined
                }
                onClick={() => onPick(option)}>
                {labelOption(option)}
              </ContextMenu.Item>
            );
          })}
        </Fragment>
      );
    });
  };

  return (
    <>
      <label className={styles.menuSearch}>
        <Search size={13} aria-hidden />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleSearchKey}
          placeholder={t("rules.search", { type: typeLabel })}
          aria-label={t("rules.search", { type: typeLabel })}
          autoFocus
        />
      </label>
      <div className={styles.menuList}>
        {ruleSets && <RuleSetSection ruleSets={ruleSets} needle={needle} />}
        {renderList()}
      </div>
      <p className={styles.menuFooter}>
        {t.rich("rules.footer", { b: (chunks) => <b>{chunks}</b> }, { type: typeLabel })}
      </p>
    </>
  );
}

export default function AddRuleMenu(props: AddRuleMenuProps) {
  const t = useT("dataTypeFields");
  return (
    <ContextMenu className={styles.addRule}>
      <ContextMenu.Trigger trigger="click" align="end">
        <button type="button" className={styles.addRuleButton} aria-haspopup="menu">
          <Plus size={13} aria-hidden />
          {t("rules.add")}
        </button>
      </ContextMenu.Trigger>
      <ContextMenu.Content className={styles.addRuleMenu}>
        <AddRuleList {...props} />
      </ContextMenu.Content>
    </ContextMenu>
  );
}
