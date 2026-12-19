"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./SettingsLayout.module.scss";

export interface SettingsNavGroup {
  label: string;
  description?: string;
  items: { id: string; label: string }[];
}

interface SettingsLayoutContextValue {
  groups: SettingsNavGroup[];
  current: string;
  select: (id: string) => void;
  detail: string | null;
  openDetail: (value: string) => void;
  closeDetail: () => void;
}

const SettingsLayoutContext = createContext<SettingsLayoutContextValue | undefined>(undefined);

function useSettingsLayout() {
  const context = useContext(SettingsLayoutContext);
  if (!context) throw new Error("SettingsLayout parts must be used within SettingsLayout");
  return context;
}

const SECTION_PARAM = "section";
const DETAIL_PARAM = "detail";

// A query parameter, not the hash: the hash belongs to modalRoute's stack of open dialogs.
const sectionFromUrl = (ids: string[]): string | null => {
  const id = new URLSearchParams(window.location.search).get(SECTION_PARAM);
  return id && ids.includes(id) ? id : null;
};

const hrefFor = (id: string) => `?${SECTION_PARAM}=${encodeURIComponent(id)}`;

const detailFromUrl = () => new URLSearchParams(window.location.search).get(DETAIL_PARAM) || null;

// Pushed, not replaced: leaving a detail page with Back has to land on the list it came from.
const pushDetail = (section: string, value: string | null) => {
  const url = new URL(window.location.href);
  url.searchParams.set(SECTION_PARAM, section);
  if (value) url.searchParams.set(DETAIL_PARAM, value);
  else url.searchParams.delete(DETAIL_PARAM);
  window.history.pushState(window.history.state, "", url);
};

const SettingsLayoutRoot = ({
  groups,
  children,
}: {
  groups: SettingsNavGroup[];
  children: ReactNode;
}) => {
  const ids = useMemo(() => groups.flatMap((group) => group.items.map((item) => item.id)), [groups]);
  const [picked, setPicked] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const current = picked && ids.includes(picked) ? picked : (ids[0] ?? "");

  // Read after mount, not in the initial state: the server render has no URL to agree with.
  useEffect(() => {
    const sync = () => {
      setPicked(sectionFromUrl(ids));
      setDetail(detailFromUrl());
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [ids]);

  const select = useCallback((id: string) => {
    setPicked(id);
    setDetail(null);
    const url = new URL(window.location.href);
    url.searchParams.set(SECTION_PARAM, id);
    url.searchParams.delete(DETAIL_PARAM);
    window.history.replaceState(window.history.state, "", url);
  }, []);

  const openDetail = useCallback(
    (value: string) => {
      setDetail(value);
      pushDetail(current, value);
    },
    [current],
  );

  const closeDetail = useCallback(() => {
    setDetail(null);
    pushDetail(current, null);
  }, [current]);

  return (
    <SettingsLayoutContext.Provider value={{ groups, current, select, detail, openDetail, closeDetail }}>
      <div className={styles.root}>{children}</div>
    </SettingsLayoutContext.Provider>
  );
};

const SettingsLayoutNav = () => {
  const { groups, current, select } = useSettingsLayout();
  const t = useT("layout");
  const navRef = useRef<HTMLElement>(null);
  const [room, setRoom] = useState({ left: false, right: false });

  // Which way there is still something hidden; the arrows only show where one step makes a difference.
  const measure = useCallback(() => {
    const nav = navRef.current;
    if (!nav) return;
    const left = nav.scrollLeft > 1;
    const right = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1;
    setRoom((current) => (current.left === left && current.right === right ? current : { left, right }));
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  // One step is most of the visible row, so the link that was cut off at the edge comes fully into view.
  const step = (direction: -1 | 1) => {
    const nav = navRef.current;
    nav?.scrollBy?.({ left: direction * nav.clientWidth * 0.7, behavior: "smooth" });
  };

  // On a phone the links sit in one row to swipe through; the open one is brought into view, only sideways.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav || nav.scrollWidth <= nav.clientWidth) return;
    const link = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (!link) return;
    nav.scrollTo?.({ left: link.offsetLeft - (nav.clientWidth - link.offsetWidth) / 2, behavior: "smooth" });
  }, [current]);

  const open = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    select(id);
  };

  return (
    <nav ref={navRef} className={styles.nav} aria-label={t("settingsNav")} onScroll={measure}>
      <button
        type="button"
        className={`${styles.step} ${styles.stepLeft} ${room.left ? "" : styles.stepHidden}`.trim()}
        aria-label={t("settingsNavBack")}
        tabIndex={room.left ? 0 : -1}
        onClick={() => step(-1)}>
        <ChevronLeft size={18} aria-hidden />
      </button>
      {groups.map((group) => (
        <div key={group.label} className={styles.group}>
          <span className={styles.groupLabel}>{group.label}</span>
          {group.items.map((item) => (
            <a
              key={item.id}
              href={hrefFor(item.id)}
              className={`${styles.link} ${item.id === current ? styles.linkCurrent : ""}`}
              aria-current={item.id === current ? "page" : undefined}
              onClick={(event) => open(event, item.id)}>
              {item.label}
            </a>
          ))}
        </div>
      ))}
      <button
        type="button"
        className={`${styles.step} ${styles.stepRight} ${room.right ? "" : styles.stepHidden}`.trim()}
        aria-label={t("settingsNavForward")}
        tabIndex={room.right ? 0 : -1}
        onClick={() => step(1)}>
        <ChevronRight size={18} aria-hidden />
      </button>
    </nav>
  );
};

const SettingsLayoutContent = ({ children }: { children: ReactNode }) => {
  const { groups, current } = useSettingsLayout();
  const group = groups.find((candidate) => candidate.items.some((item) => item.id === current));

  return (
    <div className={styles.content}>
      {group && (
        <div className={styles.contentGroupHeader}>
          <h2 className={styles.contentGroupTitle}>{group.label}</h2>
          {group.description && (
            <p className={styles.contentGroupDescription}>{group.description}</p>
          )}
        </div>
      )}
      {children}
    </div>
  );
};

const SettingsLayoutSection = ({
  id,
  wide = false,
  children,
}: {
  id: string;
  wide?: boolean;
  children: ReactNode;
}) => {
  const { current } = useSettingsLayout();
  if (id !== current) return null;
  return (
    <section id={id} className={`${styles.section} ${wide ? styles.sectionWide : ""}`}>
      {children}
    </section>
  );
};

/** The sub-page of the current section, e.g. one member of the members list. */
export function useSettingsDetail() {
  const { current, detail, openDetail, closeDetail } = useSettingsLayout();
  const detailHref = useCallback(
    (value: string) =>
      `?${SECTION_PARAM}=${encodeURIComponent(current)}&${DETAIL_PARAM}=${encodeURIComponent(value)}`,
    [current],
  );
  return { detail, open: openDetail, close: closeDetail, hrefFor: detailHref };
}

SettingsLayoutRoot.displayName = "SettingsLayout.Root";
SettingsLayoutNav.displayName = "SettingsLayout.Nav";
SettingsLayoutContent.displayName = "SettingsLayout.Content";
SettingsLayoutSection.displayName = "SettingsLayout.Section";

const SettingsLayout = Object.assign(SettingsLayoutRoot, {
  Nav: SettingsLayoutNav,
  Content: SettingsLayoutContent,
  Section: SettingsLayoutSection,
});

export default SettingsLayout;
