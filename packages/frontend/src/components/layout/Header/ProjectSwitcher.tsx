"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { Check, LayoutGrid, Plus, Search, Settings } from "lucide-react";
import { Dropdown, Modal, useDropdownClose } from "@/components/ui";
import { useModalContext } from "@/components/ui/Modal/Modal";
import {
  CreateProjectModal,
  partitionProjects,
  recordRecentProject,
  type ProjectResponse,
  type SwitcherEntry,
} from "@/features/project";
import { useT } from "@/i18n";
import { PROJECT_NAME } from "@core/utils/constants";
import { ROUTES, projectRef, type ProjectRef } from "@/utils/routes";
import styles from "./ProjectSwitcher.module.scss";

interface ProjectSwitcherProps {
  projects: ProjectResponse[];
  currentProjectRef: ProjectRef;
  onSelect?: (ref: ProjectRef) => void;
}

interface Entry extends SwitcherEntry {
  id: string;
}

function monogram(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

interface ProjectListProps {
  entries: Entry[];
  recent: string[];
  currentProjectRef: ProjectRef;
  onSelect?: (ref: ProjectRef) => void;
}

// Mounted only while the menu is open, so query and highlight reset on every close.
function ProjectList({ entries, recent, currentProjectRef, onSelect }: ProjectListProps) {
  const close = useDropdownClose();
  const t = useT("layout");
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const activeRef = useRef<HTMLDivElement>(null);

  const groups = useMemo(() => partitionProjects(entries, recent, query), [entries, recent, query]);
  const ordered = useMemo(() => [...groups.recent, ...groups.rest], [groups]);

  useEffect(() => setActive(0), [query]);
  // Braces matter: since Chrome 150 scrollIntoView returns a Promise, which React would call as cleanup.
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  const pick = (entry: Entry) => {
    onSelect?.(entry.ref as ProjectRef);
    close();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (ordered.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + ordered.length) % ordered.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const entry = ordered[active];
      if (entry) pick(entry);
    }
  };

  const renderItem = (entry: Entry, index: number) => {
    const isCurrent = entry.ref === currentProjectRef;
    const isActive = index === active;
    return (
      <div key={entry.id} ref={isActive ? activeRef : undefined}>
        <Dropdown.Item
          value={entry.ref}
          selected={isCurrent}
          className={isActive ? styles.itemActive : ""}
          onClick={() => pick(entry)}>
          <span className={styles.avatar}>{monogram(entry.name)}</span>
          <span className={styles.itemText}>
            <span className={styles.itemName}>{entry.name}</span>
            <span className={styles.itemSub}>{entry.slug}</span>
          </span>
          {isCurrent && <Check size={16} className={styles.check} />}
        </Dropdown.Item>
      </div>
    );
  };

  return (
    <>
      <div className={styles.searchRow}>
        <Search size={14} className={styles.searchIcon} />
        <input
          autoFocus
          className={styles.search}
          value={query}
          placeholder={t("switcher.find")}
          aria-label={t("switcher.findLabel")}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>

      <div className={styles.list}>
        {ordered.length === 0 && <div className={styles.empty}>{t("switcher.noMatches")}</div>}

        {groups.recent.length > 0 && (
          <>
            <div className={styles.groupLabel}>{t("switcher.recent")}</div>
            {groups.recent.map((entry, i) => renderItem(entry, i))}
          </>
        )}

        {groups.rest.length > 0 && (
          <>
            <div className={styles.groupLabel}>
              {query
                ? t("switcher.results")
                : groups.recent.length > 0
                  ? t("switcher.all")
                  : PROJECT_NAME}
            </div>
            {groups.rest.map((entry, i) => renderItem(entry, groups.recent.length + i))}
          </>
        )}
      </div>
    </>
  );
}

function ProjectSwitcherInner({ projects, currentProjectRef, onSelect }: ProjectSwitcherProps) {
  const t = useT("layout");
  const router = useRouter();
  const { open: openNewProject } = useModalContext();
  const [recent, setRecent] = useState<string[]>([]);

  const current = projects.find((p) => projectRef(p.slug) === currentProjectRef);

  // In an effect, not during render: localStorage does not exist on the server.
  useEffect(() => setRecent(recordRecentProject(currentProjectRef)), [currentProjectRef]);

  const entries = useMemo<Entry[]>(
    () => projects.map((p) => ({ id: p.id, ref: projectRef(p.slug), name: p.name, slug: p.slug })),
    [projects],
  );

  return (
    <Dropdown variant="menu" className={styles.switcher}>
      <Dropdown.Trigger>
        <span className={styles.triggerInner}>
          <span className={styles.avatar}>{monogram(current?.name ?? PROJECT_NAME)}</span>
          <span className={styles.triggerName}>{current?.name ?? t("switcher.select")}</span>
        </span>
      </Dropdown.Trigger>

      <Dropdown.Content className={styles.content}>
        <ProjectList
          entries={entries}
          recent={recent}
          currentProjectRef={currentProjectRef}
          onSelect={onSelect}
        />

        <Dropdown.Separator />

        <Dropdown.Item
          value="__projects__"
          className={`${styles.actionItem} ${styles.mobileOnly}`}
          onClick={() => router.push(ROUTES.projects)}>
          <LayoutGrid size={16} className={styles.actionIcon} />
          <span className={styles.actionLabel}>{t("switcher.all")}</span>
        </Dropdown.Item>

        <Dropdown.Item
          value="__settings__"
          className={styles.actionItem}
          onClick={() => router.push(ROUTES.projectSettings(currentProjectRef))}>
          <Settings size={16} className={styles.actionIcon} />
          <span className={styles.actionLabel}>{t("switcher.settings")}</span>
        </Dropdown.Item>

        <Dropdown.Item value="__new__" className={styles.actionItem} onClick={openNewProject}>
          <Plus size={16} className={styles.actionIcon} />
          <span className={styles.actionLabel}>{t("switcher.new")}</span>
        </Dropdown.Item>
      </Dropdown.Content>
    </Dropdown>
  );
}

export default function ProjectSwitcher(props: ProjectSwitcherProps) {
  return (
    <Modal>
      <ProjectSwitcherInner {...props} />
      <CreateProjectModal />
    </Modal>
  );
}
