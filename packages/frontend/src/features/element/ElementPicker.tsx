"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronRight } from "lucide-react";
import { ELEMENT_TYPES, refKey } from "@genara-io/model";
import type { ElementTypeName } from "@core/schemas/flow";
import { Checkbox } from "@/components/ui";
import { EndMark, EndName, KindMark } from "@/features/graph/components/KindMark";
import type { Edge, End, Graph } from "@/features/graph/model";
import { partnerGroups, partnerTypes, type Anchor, type PartnerGroup } from "@/features/graph/partners";
import type { Point } from "@/features/graph/route";
import { useT } from "@/i18n";
import { usePickerSizeStore } from "@/store/pickerSizeStore";
import NewElementMenu from "./NewElementMenu";
import { GRIPS, resized, type Frame, type Grip } from "./resize";
import styles from "./ElementPicker.module.scss";

const SIZE = { w: 372, h: 460 };
const SMALLEST = { w: 300, h: 240 };
const EDGE = 12;
/** Up to so many elements, every group stands open. */
const FEW = 24;

type Props = {
  projectId: string;
  graph: Graph;
  edges: readonly Edge[];
  title: string;
  /** What they are to be connected with: only what fits there is shown. */
  anchor?: Anchor;
  /** Leaves out what is connected with it already. */
  onlyNew?: boolean;
  /** What the canvas shows already, by key: marked, and left out when a whole group is chosen. */
  present?: ReadonlySet<string>;
  /** The corner to open at, on the screen; on the left of it for what comes in. */
  at: Point;
  submitLabel: (count: number) => string;
  onPick: (ends: End[]) => void;
  onClose: () => void;
};

/** Picks elements, as many at once as wanted: a search, the elements by service and kind, and what does not exist yet. */
export default function ElementPicker({ projectId, graph, edges, title, anchor, onlyNew, present, at, submitLabel, onPick, onClose }: Props) {
  const t = useT("connection");
  const frame = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set());

  const all = useMemo(() => partnerGroups(graph, edges, { anchor, onlyNew }), [graph, edges, anchor, onlyNew]);
  const groups = useMemo(() => (query.trim() ? partnerGroups(graph, edges, { anchor, onlyNew, query }) : all), [graph, edges, anchor, onlyNew, query, all]);
  const types = useMemo(() => (anchor ? ELEMENT_TYPES.filter((type) => anchor.ends.some((end) => partnerTypes(end.type, anchor.way).includes(type))) : [...ELEMENT_TYPES]), [anchor]);
  const total = groups.reduce((sum, group) => sum + group.partners.length, 0);
  const isOpen = (group: PartnerGroup) => (query.trim() !== "" || total <= FEW || groups.length === 1) !== turned.has(group.id);
  // An operation that was typed is in no list; it stays known as long as it is chosen.
  const [named, setNamed] = useState<ReadonlyMap<string, End>>(new Map());

  // A press outside closes it, but not one in a dialog it has opened.
  useEffect(() => {
    const onPress = (event: PointerEvent) => {
      const target = event.target as Element;
      if (frame.current?.contains(target) || target.closest("dialog")) return;
      onClose();
    };
    document.addEventListener("pointerdown", onPress, true);
    return () => document.removeEventListener("pointerdown", onPress, true);
  }, [onClose]);

  const toggle = (ends: End[], on: boolean) => {
    setPicked((before) => {
      const next = new Set(before);
      for (const { key } of ends) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });
    const unknown = ends.filter((end) => !graph.ends.has(end.key));
    if (unknown.length > 0) setNamed((before) => new Map([...before, ...unknown.map((end) => [end.key, end] as const)]));
  };
  const submit = (keys: Iterable<string>) => {
    const ends = [...keys].flatMap((key) => graph.ends.get(key) ?? named.get(key) ?? []);
    if (ends.length === 0) return;
    onPick(ends);
    onClose();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // Keys of a dialog opened from here come by as well.
    if ((event.target as Element).closest("dialog")) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    }
    if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    if (picked.size > 0) return submit(picked);
    // What was searched for and is the only one left needs no tick.
    const only = query.trim() && total === 1 ? groups[0]?.partners[0]?.end : undefined;
    if (only) {
      onPick([only]);
      onClose();
    }
  };

  // As large as it was pulled the last time, and from the first pull on exactly what is pulled now.
  const { size: usual = SIZE, setSize } = usePickerSizeStore();
  const [size] = useState(usual);
  const [pulled, setPulled] = useState<Frame>();
  const pull = (grip: Grip) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !frame.current) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const { left, top, width, height } = frame.current.getBoundingClientRect();
    const start = { x: event.clientX, y: event.clientY };
    let now: Frame | undefined;
    handle.setPointerCapture(event.pointerId);
    handle.onpointermove = (move) => {
      now = resized({ left, top, w: width, h: height }, grip, move.clientX - start.x, move.clientY - start.y, { min: SMALLEST, within: { w: window.innerWidth, h: window.innerHeight }, margin: EDGE });
      setPulled(now);
    };
    handle.onlostpointercapture = () => {
      handle.onpointermove = null;
      if (now) setSize({ w: now.w, h: now.h });
    };
  };

  const left = anchor?.way === "in" ? at.x - size.w : at.x;
  const place = pulled
    ? { left: pulled.left, top: pulled.top, width: pulled.w, height: pulled.h }
    : {
        left: Math.max(EDGE, Math.min(left, window.innerWidth - size.w - EDGE)),
        top: Math.max(EDGE, Math.min(at.y, window.innerHeight - size.h - EDGE)),
        width: `min(${size.w}px, calc(100vw - ${EDGE * 2}px))`,
        maxHeight: `min(${size.h}px, calc(100vh - ${EDGE * 2}px))`,
      };

  return createPortal(
    <div ref={frame} className={styles.picker} style={place} role="dialog" aria-label={title} onKeyDown={onKeyDown}>
      <div className={styles.head}>
        <strong>{title}</strong>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("pick.search")} aria-label={t("pick.search")} autoFocus />
      </div>
      <div className={styles.list}>
        {groups.length === 0 && <p className={styles.none}>{t(all.length === 0 ? "pick.nothing" : "pick.noMatch")}</p>}
        {groups.map((group) => {
          const name = group.name ?? t(`access.kind.${group.type as ElementTypeName}`);
          const open = isOpen(group);
          // A whole group means what is missing of it; what the canvas shows is added again only one by one.
          const missing = group.partners.filter(({ end }) => !present?.has(end.key));
          const chosen = missing.filter(({ end }) => picked.has(end.key)).length;
          return (
            <section key={group.id}>
              <div className={styles.group}>
                <button type="button" aria-expanded={open} onClick={() => setTurned((before) => new Set(before.has(group.id) ? [...before].filter((id) => id !== group.id) : [...before, group.id]))}>
                  <ChevronRight size={13} aria-hidden />
                  <KindMark type={group.type} size={13} />
                  <span className={styles.name}>{name}</span>
                  <span className={styles.count}>{group.partners.length}</span>
                </button>
                {missing.length > 1 && (
                  <Checkbox className={styles.whole}>
                    <Checkbox.Label>{t("pick.whole")}</Checkbox.Label>
                    <Checkbox.Input
                      checked={chosen === missing.length}
                      indeterminate={chosen > 0 && chosen < missing.length}
                      aria-label={t("pick.wholeOf", { name })}
                      onChange={() => toggle(missing.map(({ end }) => end), chosen < missing.length)}
                    />
                    <Checkbox.Indicator />
                  </Checkbox>
                )}
              </div>
              {open && group.type === "externalTool" && <p className={styles.hint}>{t("pick.operation")}</p>}
              {open &&
                group.partners.map(({ end, connected }) => (
                  <label key={end.key} className={styles.row}>
                    <Checkbox.Input checked={picked.has(end.key)} onChange={(event) => toggle([end], event.target.checked)} />
                    <Checkbox.Indicator />
                    <EndMark end={end} />
                    <EndName end={end} />
                    {(connected || present?.has(end.key)) && <span className={styles.tag}>{t(present?.has(end.key) ? "pick.present" : "pick.connected")}</span>}
                  </label>
                ))}
            </section>
          );
        })}
      </div>
      <div className={styles.foot}>
        <NewElementMenu projectId={projectId} label={t("create.open")} types={types} onCreated={({ type, id }) => setPicked((before) => new Set([...before, refKey({ type, id })]))} />
        <button type="button" className="cta-button small-button" disabled={picked.size === 0} onClick={() => submit(picked)}>
          {submitLabel(picked.size)}
        </button>
      </div>
      {GRIPS.map((grip) => (
        <div key={grip} className={styles.grip} data-grip={grip} onPointerDown={pull(grip)} aria-hidden />
      ))}
    </div>,
    document.body,
  );
}
