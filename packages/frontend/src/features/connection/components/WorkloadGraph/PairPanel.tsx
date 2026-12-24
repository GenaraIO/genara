"use client";

import { useT } from "@/i18n";
import type { MapPair } from "../../graph/map";
import { flowsOf, isUnflowed, nodeLookup, type End, type Graph, type Scope } from "../../graph/model";
import Panel from "../ConnectionCanvas/Panel";
import { EndName, kindClass, KindMark } from "../KindMark";
import styles from "./WorkloadGraph.module.scss";

type Props = {
  graph: Graph;
  open?: Scope;
  pair: MapPair;
  names: [string, string];
  onOpen: (element: End) => void;
  onClose: () => void;
};

/** What talks over one line, by direction: which element calls which, how, and the flows that show why. */
export default function PairPanel({ graph, open, pair, names, onOpen, onClose }: Props) {
  const t = useT("connection");
  const nodeOf = nodeLookup(graph, open?.inside);
  const directions = [
    { from: pair.a, label: t("pair.calls", { a: names[0], b: names[1] }) },
    { from: pair.b, label: t("pair.calls", { a: names[1], b: names[0] }) },
  ].map((direction) => ({ ...direction, links: pair.links.filter((link) => nodeOf(link.from) === direction.from) }));

  return (
    <Panel title={t("map.pair", { a: names[0], b: names[1] })} label={t("pair.label")} closeLabel={t("pair.close")} onClose={onClose}>
      {directions
        .filter((direction) => direction.links.length > 0)
        .map((direction) => (
          <section key={direction.from}>
            <h3>{direction.label}</h3>
            {direction.links.map((link) => {
              const flows = flowsOf(link).map((flow) => flow.name).join(", ");
              const unflowed = isUnflowed(link.edges);
              return (
                <button key={link.edges.map((edge) => edge.id).join(" ")} type="button" onClick={() => onOpen(link.from)}>
                  {[link.from, ...(link.via ? [link.via] : []), link.to].map((end, i) => (
                    <span key={i} className={styles.panelEnd}>
                      <KindMark type={end.type} size={13} />
                      <EndName end={end} whole />
                    </span>
                  ))}
                  <span className={styles.panelFacts}>
                    <span className={`${styles.kind} ${kindClass(link.kind)}`}>{t(`link.${link.kind}`)}</span>
                    <span className={`${styles.name} ${unflowed ? styles.warning : ""}`} title={flows}>
                      {unflowed ? t("list.unflowed") : flows}
                    </span>
                  </span>
                </button>
              );
            })}
          </section>
        ))}
    </Panel>
  );
}
