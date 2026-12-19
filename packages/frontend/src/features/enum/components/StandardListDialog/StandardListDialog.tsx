"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  CalendarDays,
  CalendarRange,
  Clock,
  Coins,
  Globe,
  Hash,
  Languages,
  Ruler,
  Search,
} from "lucide-react";
import { Checkbox, Modal, Select, Textbox } from "@/components/ui";
import { errorText, intlLocale, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useEnumMutations } from "../../hooks";
import { buildEnumBody, buildMemberKey, collectEnumDraftIssues, type EnumDraft } from "../../model";
import type { EnumResponse } from "@core/schemas/enum";
import type { StandardItem, StandardList, StandardListId } from "../../standardLists";
import styles from "./StandardListDialog.module.scss";

const MAX_MEMBERS = 200;

const ICONS: Record<StandardListId, ReactNode> = {
  countries: <Globe size={15} />,
  currencies: <Coins size={15} />,
  languages: <Languages size={15} />,
  timeZones: <Clock size={15} />,
  httpStatus: <Hash size={15} />,
  units: <Ruler size={15} />,
  weekdays: <CalendarDays size={15} />,
  months: <CalendarRange size={15} />,
};

type LoadedList = { list: StandardList; items: StandardItem[] };

// The lists load on demand, so the codes and the Intl lookups stay out of the page bundle.
function useStandardLists(locale: string): LoadedList[] {
  const [loaded, setLoaded] = useState<LoadedList[]>([]);
  useEffect(() => {
    let alive = true;
    void import("../../standardLists").then(({ STANDARD_LISTS, loadStandardItems }) => {
      if (alive)
        setLoaded(STANDARD_LISTS.map((list) => ({ list, items: loadStandardItems(list, locale) })));
    });
    return () => {
      alive = false;
    };
  }, [locale]);
  return loaded;
}

type Props = {
  projectId: string;
  takenNames: string[];
  onClose: () => void;
  onCreated: (saved: EnumResponse) => void;
};

/** Ready-made value lists such as countries or currencies, taken whole or in part as a new enum. */
export default function StandardListDialog({ projectId, takenNames, onClose, onCreated }: Props) {
  const t = useT("enum");
  const tCommon = useT("common");
  const lists = useStandardLists(intlLocale());
  const { create } = useEnumMutations(projectId);
  const [listQuery, setListQuery] = useState("");
  const [activeId, setActiveId] = useState<StandardListId>("countries");
  const active = lists.find((entry) => entry.list.id === activeId);

  const visibleLists = lists.filter((entry) =>
    `${t(`standard.list.${entry.list.id}`)} ${entry.list.source}`
      .toLowerCase()
      .includes(listQuery.trim().toLowerCase()),
  );

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content className={styles.content}>
        <Modal.Header className={styles.header}>
          <div>
            <h2 className={styles.title}>{t("standard.title")}</h2>
            <p className={styles.subtitle}>{t("standard.subtitle")}</p>
          </div>
          <Modal.Close />
        </Modal.Header>
        <div className={styles.layout}>
          <nav className={styles.lists} aria-label={t("standard.lists")}>
            <Textbox.InputWrapper className={styles.search}>
              <Search size={14} aria-hidden />
              <Textbox.Input
                aria-label={t("standard.search")}
                placeholder={t("standard.search")}
                value={listQuery}
                onChange={(event) => setListQuery(event.target.value)}
              />
            </Textbox.InputWrapper>
            {visibleLists.map(({ list, items }) => (
              <button
                key={list.id}
                type="button"
                aria-pressed={list.id === activeId}
                className={`${styles.listRow} ${list.id === activeId ? styles.listRowActive : ""}`}
                onClick={() => setActiveId(list.id)}>
                <span className={styles.listIcon}>{ICONS[list.id]}</span>
                <span className={styles.listText}>
                  <span className={styles.listName}>{t(`standard.list.${list.id}`)}</span>
                  <span className={styles.listSource}>{list.source}</span>
                </span>
                <span className={styles.listCount}>{items.length}</span>
              </button>
            ))}
          </nav>
          {active ? (
            <ListPicker
              key={active.list.id}
              loaded={active}
              takenNames={takenNames}
              busy={create.isPending}
              onCancel={onClose}
              onSubmit={async (draft) => {
                try {
                  const saved = await create.mutateAsync(buildEnumBody(draft));
                  onCreated(saved);
                } catch (e) {
                  toast.error(apiErrorMessage(e, "ERR_CLIENT_ENUM_SAVE_FAILED"));
                }
              }}
            />
          ) : (
            <p className={styles.loading}>{tCommon("loading")}</p>
          )}
        </div>
      </Modal.Content>
    </Modal>
  );
}

type PickerProps = {
  loaded: LoadedList;
  takenNames: string[];
  busy: boolean;
  onCancel: () => void;
  onSubmit: (draft: EnumDraft) => void;
};

function ListPicker({ loaded, takenNames, busy, onCancel, onSubmit }: PickerProps) {
  const t = useT("enum");
  const tCommon = useT("common");
  const { list, items } = loaded;
  const tooLong = items.length > MAX_MEMBERS;
  const [name, setName] = useState(list.enumName);
  const [take, setTake] = useState<"all" | "some">(tooLong ? "some" : "all");
  const [picked, setPicked] = useState<string[]>([]);
  const [filter, setFilter] = useState("");
  const [tried, setTried] = useState(false);

  const shown = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) =>
      [item.value, item.name, item.hint ?? ""].some((text) => text.toLowerCase().includes(needle)),
    );
  }, [items, filter]);

  const chosen = take === "all" ? items : items.filter((item) => picked.includes(item.value));
  const draft: EnumDraft = {
    name,
    description: list.source,
    kind: list.kind,
    members: chosen.map((item) => ({
      key: buildMemberKey(),
      name: item.name,
      value: item.value,
      description: "",
    })),
  };
  const nameTaken = takenNames.some((taken) => taken.toLowerCase() === name.trim().toLowerCase());
  const issues = collectEnumDraftIssues(draft);
  const nameError = nameTaken ? errorText("ERR_ENUM_NAME_TAKEN") : undefined;

  const toggle = (value: string) =>
    setPicked((current) =>
      current.includes(value)
        ? current.filter((each) => each !== value)
        : current.length < MAX_MEMBERS
          ? [...current, value]
          : current,
    );

  const submit = () => {
    setTried(true);
    if (issues.length > 0 || nameTaken) return;
    onSubmit(draft);
  };

  return (
    <section className={styles.picker} aria-label={t(`standard.list.${list.id}`)}>
      <div className={styles.pickerHead}>
        <h3 className={styles.pickerTitle}>{t(`standard.list.${list.id}`)}</h3>
        <span className={styles.pickerMeta}>
          {t("standard.meta", { source: list.source, count: items.length })}
        </span>
      </div>

      <div className={styles.controls}>
        <Textbox.Root label={t("standard.name")} errorText={nameError}>
          <Textbox.InputWrapper className="input-secondary" hasError={!!nameError}>
            <Textbox.Input value={name} onChange={(event) => setName(event.target.value)} />
          </Textbox.InputWrapper>
        </Textbox.Root>
        <Select.Root label={t("standard.take")} className={styles.take}>
          <Select.Input
            value={take}
            options={[
              {
                value: "all",
                label: t("standard.all", { count: items.length }),
                disabled: tooLong,
              },
              { value: "some", label: t("standard.some") },
            ]}
            onValueChange={(next) => setTake(next as "all" | "some")}
          />
        </Select.Root>
      </div>
      {tooLong && <p className={styles.limit}>{t("standard.limit", { max: MAX_MEMBERS })}</p>}

      <div className={styles.items}>
        <div className={styles.itemsHead}>
          <Textbox.InputWrapper className={styles.filter}>
            <Search size={13} aria-hidden />
            <Textbox.Input
              aria-label={t("standard.filter")}
              placeholder={t("standard.filter")}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
          </Textbox.InputWrapper>
          <span className={styles.picked}>{t("standard.picked", { count: chosen.length })}</span>
        </div>
        <div className={styles.itemRows}>
          {shown.length === 0 && <p className={styles.noMatch}>{t("standard.noMatch")}</p>}
          {shown.map((item) => (
            <Checkbox key={item.value} className={styles.item}>
              <Checkbox.Input
                checked={take === "all" || picked.includes(item.value)}
                disabled={take === "all"}
                onChange={() => toggle(item.value)}
              />
              <Checkbox.Indicator />
              <Checkbox.Label className={styles.itemLabel}>
                <span className={styles.itemCode}>{item.value}</span>
                <span className={styles.itemName}>{item.name}</span>
                {item.hint && item.hint !== item.name && (
                  <span className={styles.itemHint}>{item.hint}</span>
                )}
              </Checkbox.Label>
            </Checkbox>
          ))}
        </div>
      </div>

      {tried && issues.length > 0 && (
        <ul className={styles.issues} role="alert">
          {issues.map((code) => (
            <li key={code}>{errorText(code)}</li>
          ))}
        </ul>
      )}

      <footer className={styles.footer}>
        <span className={styles.footnote}>
          {t("standard.footer", { name: name.trim() || list.enumName, count: chosen.length })}
        </span>
        <button type="button" className="secondary-button medium-button" onClick={onCancel}>
          {tCommon("action.cancel")}
        </button>
        <button
          type="button"
          className="cta-button medium-button"
          disabled={busy || chosen.length === 0}
          onClick={submit}>
          {t("standard.submit", { name: name.trim() || list.enumName })}
        </button>
      </footer>
    </section>
  );
}
