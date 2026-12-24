"use client";

import { X } from "lucide-react";
import { useT } from "@/i18n";
import type { MapPair } from "../../graph/map";
import { flowNames, isUnflowed, workloadLookup, type Graph } from "../../graph/model";
import { EndName, kindClass, KindMark } from "../KindMark";
import styles from "./WorkloadGraph.module.scss";

export const PANEL_WIDTH = 348;

type Props = {
  graph: Graph;
  pair: MapPair;
  names: [string, string];
  onOpen: (workloadId: string, element: string) => void;
  onClose: () => void;
};

/** What talks over one line, by direction: which element calls which, how, and the flow that shows why. */
export default function PairPanel({ graph, pair, names, onOpen, onClose }: Props) {
  const t = useT("connection");
  const workloadOf = workloadLookup(graph);
  const directions = [
    { from: pair.a, label: t("pair.calls", { a: names[0], b: names[1] }) },
    { from: pair.b, label: t("pair.calls", { a: names[1], b: names[0] }) },
  ].map((direction) => ({ ...direction, links: pair.links.filter((link) => workloadOf(link.from) === direction.from) }));

  return (
    <aside className={styles.panel} aria-label={t("pair.label")} style={{ width: PANEL_WIDTH }}>
      <header>
        <h2>{t("map.pair", { a: names[0], b: names[1] })}</h2>
        <button type="button" onClick={onClose} aria-label={t("pair.close")}>
          <X size={15} />
        </button>
      </header>
      <div className={styles.panelBody}>
        {directions
          .filter((direction) => direction.links.length > 0)
          .map((direction) => (
            <section key={direction.from}>
              <h3>{direction.label}</h3>
              {direction.links.map((link) => {
                const flows = flowNames(link.edges);
                const unflowed = isUnflowed(link.edges);
                return (
                  <button key={link.edges.map((edge) => edge.id).join(" ")} type="button" onClick={() => onOpen(direction.from, link.from.key)}>
                    {[link.from, ...(link.via ? [link.via] : []), link.to].map((end, i) => (
                      <span key={i} className={styles.panelEnd}>
                        <KindMark type={end.type} size={13} />
                        <EndName end={end} whole />
                      </span>
                    ))}
                    <span className={styles.panelFacts}>
                      <span className={`${styles.kind} ${kindClass(link.kind)}`}>{t(`link.${link.kind}`)}</span>
                      <span className={`${styles.name} ${unflowed ? styles.warning : ""}`} title={flows.join(", ")}>
                        {unflowed ? t("list.unflowed") : flows.join(", ")}
                      </span>
                    </span>
                  </button>
                );
              })}
            </section>
          ))}
      </div>
    </aside>
  );
}
