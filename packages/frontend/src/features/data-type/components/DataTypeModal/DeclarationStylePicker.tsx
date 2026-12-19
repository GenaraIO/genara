"use client";

import { useId, useRef, type KeyboardEvent } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Braces,
  ChevronDown,
  Puzzle,
  TriangleAlert,
  Type as TypeIcon,
} from "lucide-react";
import { ContextMenu, Select } from "@/components/ui";
import { PluginMark, type ContributedDeclarationStyle } from "@/features/plugin";
import { useT } from "@/i18n";
import {
  builtinRef,
  DeclarationStyle,
  ENUM_NOTATIONS,
  formatEnumSample,
  isEnumStyle,
  pluginRef,
  type DeclarationStyleRef,
} from "./dataTypePreview";
import styles from "./DeclarationStylePicker.module.scss";

interface Props {
  value: DeclarationStyleRef | undefined;
  contributed?: ContributedDeclarationStyle[];
  /** The stored style resolves to nothing; its raw id stays visible as the picked card. */
  orphanedStyle?: string;
  errorText?: string;
  onChange: (style: DeclarationStyleRef) => void;
  /** How many cards fit in the row; the rest goes behind "More styles". */
  maxVisible?: number;
  /** A plugin just added: its styles get a visible card so the user sees what arrived. */
  highlightPluginId?: string;
  /** The Plugins page, filtered to styles that fit the project. */
  pluginsHref?: string;
}

type Card =
  | { key: string; kind: "builtin"; style: DeclarationStyle }
  | { key: string; kind: "plugin"; style: ContributedDeclarationStyle }
  | { key: string; kind: "orphan"; style: string };

const BUILTIN_STYLES = [DeclarationStyle.Interface, DeclarationStyle.Type] as const;
const BUILTIN_ICONS = {
  [DeclarationStyle.Interface]: Braces,
  [DeclarationStyle.Type]: TypeIcon,
} as const;

const buildPluginKey = (style: ContributedDeclarationStyle) =>
  `plugin:${style.pluginId}:${style.id}`;

// Every enum spelling shares one card; the spelling is picked in the notation select.
function buildValueKey(
  value: DeclarationStyleRef | undefined,
  orphaned: string | undefined,
): string {
  if (orphaned) return "orphan";
  if (!value) return "";
  if (value.kind === "plugin") return `plugin:${value.pluginId}:${value.style}`;
  return isEnumStyle(value) ? `builtin:${DeclarationStyle.Enum}` : `builtin:${value.style}`;
}

// The picked style and a just-added plugin's styles always get a card; the order stays the catalog's.
function splitPluginStyles(
  contributed: ContributedDeclarationStyle[],
  slots: number,
  pickedKey: string,
  highlightPluginId: string | undefined,
) {
  const rank = (style: ContributedDeclarationStyle) => {
    if (buildPluginKey(style) === pickedKey) return 0;
    return style.pluginId === highlightPluginId ? 1 : 2;
  };
  const chosen = new Set(
    [...contributed]
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, Math.max(slots, 0))
      .map(buildPluginKey),
  );
  return {
    visible: contributed.filter((style) => chosen.has(buildPluginKey(style))),
    hidden: contributed.filter((style) => !chosen.has(buildPluginKey(style))),
  };
}

function buildCards(
  contributed: ContributedDeclarationStyle[],
  orphanedStyle: string | undefined,
  maxVisible: number,
  pickedKey: string,
  highlightPluginId: string | undefined,
) {
  const builtins: Card[] = BUILTIN_STYLES.map((style) => ({
    key: `builtin:${style}`,
    kind: "builtin",
    style,
  }));
  const orphan: Card[] = orphanedStyle
    ? [{ key: "orphan", kind: "orphan", style: orphanedStyle }]
    : [];
  const slots = maxVisible - builtins.length - orphan.length;
  const { visible, hidden } = splitPluginStyles(contributed, slots, pickedKey, highlightPluginId);
  const plugins: Card[] = visible.map((style) => ({
    key: buildPluginKey(style),
    kind: "plugin",
    style,
  }));
  return { cards: [...builtins, ...plugins, ...orphan], hidden };
}

function StyleTile({ card }: { card: Card }) {
  if (card.kind === "plugin") {
    return (
      <span className={`${styles.tile} ${styles.tilePlugin}`} aria-hidden="true">
        <PluginMark pluginId={card.style.pluginId} size={14} />
      </span>
    );
  }
  if (card.kind === "orphan") {
    return (
      <span className={`${styles.tile} ${styles.tileMissing}`} aria-hidden="true">
        <TriangleAlert size={14} />
      </span>
    );
  }
  const Icon = BUILTIN_ICONS[card.style as keyof typeof BUILTIN_ICONS];
  return (
    <span className={`${styles.tile} ${styles.tileBuiltin}`} aria-hidden="true">
      <Icon size={14} strokeWidth={2.2} />
    </span>
  );
}

export default function DeclarationStylePicker({
  value,
  contributed = [],
  orphanedStyle,
  errorText,
  onChange,
  maxVisible = 5,
  highlightPluginId,
  pluginsHref,
}: Props) {
  const t = useT("dataType");
  const labelId = useId();
  const errorId = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  const isEnum = isEnumStyle(value);
  const pickedKey = buildValueKey(value, orphanedStyle);
  const { cards, hidden } = buildCards(
    contributed,
    orphanedStyle,
    maxVisible,
    pickedKey,
    highlightPluginId,
  );
  const focusKey = cards.some((card) => card.key === pickedKey) ? pickedKey : cards[0]?.key;

  const readLabel = (card: Card) => {
    if (card.kind === "plugin") return card.style.label;
    if (card.kind === "orphan") return card.style;
    return t(`style.${card.style as "interface" | "type"}`);
  };
  const readOrigin = (card: Card) => {
    if (card.kind === "plugin") return card.style.pluginName;
    if (card.kind === "orphan") return t("style.missingOrigin");
    return t("style.group.builtin");
  };

  const pick = (card: Card) => {
    if (card.kind === "orphan") return;
    if (card.kind === "plugin") return onChange(pluginRef(card.style));
    onChange(builtinRef(card.style));
  };

  // Radio-group keys: arrows move the focus and the choice together, wrapping at both ends.
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const target =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? cards.length - 1
          : step
            ? (index + step + cards.length) % cards.length
            : -1;
    if (target < 0) return;
    event.preventDefault();
    const card = cards[target]!;
    groupRef.current?.querySelector<HTMLElement>(`[data-card="${card.key}"]`)?.focus();
    pick(card);
  };

  const notationOptions = ENUM_NOTATIONS.map((style) => ({
    value: style,
    label: t(`style.notation.${style}`),
    hint: formatEnumSample(style),
  }));

  return (
    <div className={styles.picker}>
      <span id={labelId} className={styles.label}>
        {t("style.declaration")}
      </span>
      <div className={styles.controls}>
        <div className={styles.groupAnchor}>
          <div
            ref={groupRef}
            role="radiogroup"
            aria-labelledby={labelId}
            aria-invalid={!!errorText || undefined}
            aria-describedby={errorText ? errorId : undefined}
            className={styles.group}>
            {cards.map((card, index) => {
              const checked = card.key === pickedKey;
              const label = readLabel(card);
              const origin = readOrigin(card);
              return (
                <button
                  key={card.key}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={card.key === focusKey ? 0 : -1}
                  data-card={card.key}
                  className={`${styles.card} ${card.kind === "orphan" ? styles.cardMissing : ""}`.trim()}
                  title={card.kind === "plugin" ? card.style.description || undefined : undefined}
                  onClick={() => pick(card)}
                  onKeyDown={(event) => handleKeyDown(event, index)}>
                  <StyleTile card={card} />
                  <span className={styles.text}>
                    <span className={styles.name} data-label={label}>
                      {label}
                    </span>
                    <span className={styles.origin}>{origin}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        {hidden.length > 0 && (
          <ContextMenu className={styles.more}>
            <ContextMenu.Trigger trigger="click">
              <button type="button" className={styles.moreButton} aria-haspopup="menu">
                {t("style.more")}
                <span className={styles.moreCount}>{hidden.length}</span>
                <ChevronDown size={13} aria-hidden="true" />
              </button>
            </ContextMenu.Trigger>
            <ContextMenu.Content className={styles.moreMenu}>
              {hidden.map((style) => (
                <ContextMenu.Item
                  key={buildPluginKey(style)}
                  icon={<PluginMark pluginId={style.pluginId} size={13} />}
                  trailing={<span className={styles.menuOrigin}>{style.pluginName}</span>}
                  onClick={() => onChange(pluginRef(style))}>
                  {style.label}
                </ContextMenu.Item>
              ))}
            </ContextMenu.Content>
          </ContextMenu>
        )}
        {pluginsHref && (
          <Link
            href={pluginsHref}
            target="_blank"
            rel="noopener"
            className={styles.browse}
            title={t("style.browsePluginsHint")}>
            <Puzzle size={13} aria-hidden="true" />
            {contributed.length === 0 ? t("style.getPluginStyles") : t("style.browsePlugins")}
            <ArrowUpRight size={12} aria-hidden="true" />
          </Link>
        )}
        {isEnum && value && (
          <div className={styles.notation}>
            <Select.Input
              ariaLabel={t("style.notation")}
              value={value.style}
              onValueChange={(style) => onChange(builtinRef(style as DeclarationStyle))}
              options={notationOptions}>
              <Select.Options />
            </Select.Input>
          </div>
        )}
      </div>
      {errorText && (
        <p id={errorId} className={styles.error}>
          {errorText}
        </p>
      )}
    </div>
  );
}
