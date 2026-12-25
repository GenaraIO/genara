"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { useT } from "@/i18n";
import type { By, TreeSection } from "../../graph/access";
import type { End } from "@/features/graph/model";
import { EndMark, EndName, KindMark } from "@/features/graph/components/KindMark";
import { showWhole } from "./showWhole";
import styles from "./AccessScreen.module.scss";

type Props = {
  sections: TreeSection[];
  by: By;
  query: string;
  onQueryChange: (query: string) => void;
  selected?: string;
  /** The service of the choice, which stands open. */
  selectedService?: string;
  /** Just created: scrolled into view. */
  created?: string;
  onSelect: (key: string) => void;
};

/** Every element that can stand on this side, services foldable into their endpoints and functions. */
export default function AccessTree({ sections, by, query, onQueryChange, selected, selectedService, created, onSelect }: Props) {
  const t = useT("connection");
  const [folded, setFolded] = useState<Readonly<Record<string, boolean>>>({});
  const find = t(by === "caller" ? "tree.findCaller" : "tree.findReceiver");

  const row = (key: string, count: number, label: { end: End } | { service: string }, nested: boolean) => (
    <button type="button" ref={key === created ? showWhole : undefined} className={[styles.treeRow, nested ? styles.treeNested : "", key === selected ? styles.treeSelected : "", count === 0 ? styles.treeEmpty : ""].join(" ")} aria-pressed={key === selected} onClick={() => onSelect(key)}>
      {"end" in label ? (
        <>
          <EndMark end={label.end} size={13} />
          <EndName end={label.end} />
        </>
      ) : (
        <>
          <KindMark type="service" />
          <strong title={label.service}>{label.service}</strong>
        </>
      )}
      <span className={styles.count}>{count > 0 ? count : "–"}</span>
    </button>
  );

  return (
    <div className={styles.tree}>
      <input type="search" className={styles.search} value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder={find} aria-label={find} />
      <div className={styles.treeScroll}>
        {sections.length === 0 && <p className={styles.nothing}>{t("tree.empty")}</p>}
        {sections.map((section) => (
          <section key={section.id}>
            <h3>{t(`tree.${section.id}`)}</h3>
            {section.rows.map((entry) => {
              if (entry.type === "end") return <div key={entry.key}>{row(entry.key, entry.count, { end: entry.end }, false)}</div>;
              const open = query.trim() !== "" || !(folded[entry.service.id] ?? entry.service.id !== selectedService);
              return (
                <div key={entry.key} className={styles.treeService}>
                  <button
                    type="button"
                    className={styles.fold}
                    aria-expanded={open}
                    aria-label={t(open ? "fold.close" : "fold.open", { name: entry.service.name })}
                    onClick={() => setFolded({ ...folded, [entry.service.id]: open })}>
                    <ChevronRight size={12} />
                  </button>
                  {row(entry.key, entry.count, { service: entry.service.name }, false)}
                  {open && entry.elements.map((element) => <div key={element.key}>{row(element.key, element.count, { end: element.end }, true)}</div>)}
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
