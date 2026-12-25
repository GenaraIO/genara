"use client";

import { useState } from "react";
import { Checkbox } from "@/components/ui";
import { EndMark, EndName } from "@/features/graph/components/KindMark";
import Panel from "@/features/graph/components/Panel";
import { pairKey, type End } from "@/features/graph/model";
import { pairsBetween, partnerTypes } from "@/features/graph/partners";
import { useT } from "@/i18n";
import styles from "./ConnectPanel.module.scss";

/** One side of what is connected; `isChosen` when every element of it is meant. */
export type Side = { name: string; ends: readonly End[]; isChosen: boolean };

type Props = {
  from: Side;
  to: Side;
  /** The pairs that are connected already. */
  known: ReadonlySet<string>;
  isBusy: boolean;
  onConnect: (pairs: { from: End; to: End }[], access: "read" | "readwrite") => void;
  onClose: () => void;
};

/** The most one request takes. */
const MOST = 5000;

/** Which elements of two groups are connected, and how far the access to a database goes. */
export default function ConnectPanel({ from, to, known, isBusy, onConnect, onClose }: Props) {
  const t = useT("connection");
  const sources = from.ends.filter((end) => to.ends.some((other) => partnerTypes(end.type, "out").includes(other.type)));
  const targets = to.ends.filter((end) => from.ends.some((other) => partnerTypes(other.type, "out").includes(end.type)));
  const [chosen, setChosen] = useState(() => ({
    from: new Set(from.isChosen || sources.length === 1 ? sources.map((end) => end.key) : []),
    to: new Set(to.isChosen || targets.length === 1 ? targets.map((end) => end.key) : []),
  }));
  const [access, setAccess] = useState<"read" | "readwrite">("read");
  const picked = pairsBetween(
    sources.filter((end) => chosen.from.has(end.key)),
    targets.filter((end) => chosen.to.has(end.key)),
  );
  const missing = picked.filter((pair) => !known.has(pairKey(pair.from, pair.to)));

  const list = (side: "from" | "to", { name }: Side, ends: End[]) => {
    const own = chosen[side];
    const set = (keys: Iterable<string>) => setChosen((before) => ({ ...before, [side]: new Set(keys) }));
    return (
      <section>
        <div className={styles.head}>
          <h3>{t(side === "from" ? "connect.from" : "connect.to", { name })}</h3>
          {ends.length > 1 && (
            <Checkbox>
              <Checkbox.Label>{t("pick.whole")}</Checkbox.Label>
              <Checkbox.Input checked={own.size === ends.length} indeterminate={own.size > 0 && own.size < ends.length} aria-label={t("pick.wholeOf", { name })} onChange={() => set(own.size < ends.length ? ends.map((end) => end.key) : [])} />
              <Checkbox.Indicator />
            </Checkbox>
          )}
        </div>
        <div className={styles.list}>
          {ends.map((end) => (
            <label key={end.key} className={styles.row}>
              {ends.length > 1 && (
                <>
                  <Checkbox.Input checked={own.has(end.key)} onChange={(event) => set(event.target.checked ? [...own, end.key] : [...own].filter((key) => key !== end.key))} />
                  <Checkbox.Indicator />
                </>
              )}
              <EndMark end={end} />
              <EndName end={end} />
            </label>
          ))}
        </div>
      </section>
    );
  };

  return (
    <Panel
      title={t("map.pair", { a: from.name, b: to.name })}
      label={t("connect.label")}
      closeLabel={t("pair.close")}
      onClose={onClose}
      foot={
        <button type="button" className="cta-button medium-button" disabled={isBusy || missing.length === 0 || missing.length > MOST} onClick={() => onConnect(picked, access)}>
          {isBusy ? t("saving") : missing.length === 0 && picked.length > 0 ? t("connect.known") : t("connect.make", { count: missing.length })}
        </button>
      }>
      {list("from", from, sources)}
      {list("to", to, targets)}
      {picked.some((pair) => pair.to.type === "database") && (
        <section>
          <h3>{t("connect.access")}</h3>
          <div className={styles.levels} role="group" aria-label={t("connect.access")}>
            {(["read", "readwrite"] as const).map((level) => (
              <button key={level} type="button" aria-pressed={access === level} onClick={() => setAccess(level)}>
                {t(`level.${level}`)}
              </button>
            ))}
          </div>
        </section>
      )}
    </Panel>
  );
}
