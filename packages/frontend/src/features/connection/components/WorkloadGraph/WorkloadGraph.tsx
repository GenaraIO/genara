"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import type { Node, NodeTypes } from "@xyflow/react";
import { Route } from "lucide-react";
import { useT } from "@/i18n";
import { useAppRouter } from "@/utils/router";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { layoutGraph } from "../../graph/layout";
import { buildMap, type Layer, type MapNode, type MapPair } from "../../graph/map";
import { collectFlows, homeOf, isInFlow, linksOf, nodeLookup, type End, type Link as GraphLink, type Scope } from "../../graph/model";
import type { ConnectionGraph } from "../../useConnectionGraph";
import ConnectionCanvas, { ToolButton } from "../ConnectionCanvas/ConnectionCanvas";
import canvasStyles from "../ConnectionCanvas/ConnectionCanvas.module.scss";
import FlowPanel from "../ConnectionCanvas/FlowPanel";
import { PANEL_ASIDE } from "../ConnectionCanvas/Panel";
import { useGraphQuery } from "../ConnectionCanvas/useGraphQuery";
import { ArrowHeads, kindClass, KindMark } from "../KindMark";
import MapCard, { sizeOf, type MapCardNode } from "./MapCard";
import PairPanel from "./PairPanel";
import styles from "./WorkloadGraph.module.scss";

const nodeTypes: NodeTypes = { card: MapCard };
const LAYERS: { id: Layer; mark: "actor" | "database" }[] = [
  { id: "outside", mark: "actor" },
  { id: "databases", mark: "database" },
];
const LINE_COLORS = { line: "var(--text-muted)", faint: "var(--border-hover)", lit: "var(--accent-primary)" };

type Sign = { kind: "http" | "rpc" | "local" | "tool" | "event"; text: string }[];

const signOf = ({ counts }: MapPair, t: ReturnType<typeof useT<"connection">>): Sign =>
  (["http", "rpc", "local", "tool", "event"] as const).filter((kind) => counts[kind] > 0).map((kind) => ({ kind, text: t(`count.${kind}`, { count: counts[kind] }) }));

/** About how wide a sign gets: its letters, a dot before each part and the space around them. */
const signWidth = (sign: Sign): number => sign.reduce((sum, { text }) => sum + text.length * 6.6 + 20, 13);

type Props = { data: ConnectionGraph; projectRef: ProjectRef; open?: Scope };

/**
 * Who talks to whom: one line per pair, a line opens what is behind it, a card the node. The whole project by its
 * workloads and tools, or one workload by its services, with only what they talk to around them.
 */
export default function WorkloadGraph({ data, projectRef, open }: Props) {
  const t = useT("connection");
  const router = useAppRouter();
  const marker = useId();
  const [layers, setLayers] = useState<ReadonlySet<Layer>>(new Set());
  const [query, setQuery] = useState("");
  const [hot, setHot] = useState<string | null>(null);
  const [panel, setPanel] = useState<{ pair: string } | "flows" | null>(null);
  const [flowId, chooseFlow] = useGraphQuery("flow");

  const { graph, edges, links } = data;
  const flows = useMemo(() => collectFlows(open ? linksOf(graph, links, open) : links), [graph, links, open]);
  const flow = flows.find((entry) => entry.id === flowId);
  const map = useMemo(() => buildMap(graph, edges, links, layers, open), [graph, edges, links, layers, open]);
  const signs = useMemo(() => new Map(map.pairs.filter((entry) => entry.main).map((entry) => [entry.id, signOf(entry, t)])), [map, t]);
  const layout = useMemo(
    () =>
      layoutGraph(
        map.nodes.map((node) => ({ id: node.id, ...sizeOf(node) })),
        map.pairs.map(({ id, a, b }) => ({ id, a, b, label: signWidth(signs.get(id) ?? []) })),
      ),
    [map, signs],
  );
  const openPair = panel !== null && panel !== "flows" ? panel.pair : null;
  const pair = map.pairs.find((entry) => entry.id === openPair && entry.main);
  const nameOf = useMemo(() => new Map(map.nodes.flatMap((node) => (node.kind === "satellite" ? [] : [[node.id, node.name] as const]))), [map]);

  // Also the node a call of the flow stays inside of.
  const flowNodes = useMemo(() => {
    if (!flow) return undefined;
    const nodeOf = nodeLookup(graph, open?.inside);
    const inFlow = (link: GraphLink) => isInFlow(link, flow.id);
    const ends = map.pairs.filter((entry) => entry.links.some(inFlow)).flatMap((entry) => [entry.a, entry.b]);
    return new Set([...ends, ...(open ? linksOf(graph, links, open) : links).filter(inFlow).flatMap((link) => [nodeOf(link.from), nodeOf(link.to)])]);
  }, [map, flow, graph, links, open]);

  // What was chosen moves out from under the panel: the two ends of a line, or the way of a flow.
  const focused = useMemo(() => (pair ? new Set([pair.a, pair.b]) : panel === "flows" ? flowNodes : undefined), [pair, panel, flowNodes]);
  const focus = useMemo(() => {
    if (!focused) return undefined;
    const ends = map.nodes.filter((node) => focused.has(node.id)).map((node) => ({ at: layout.positions.get(node.id)!, ...sizeOf(node) }));
    const x = Math.min(...ends.map((end) => end.at.x));
    const y = Math.min(...ends.map((end) => end.at.y));
    return { x, y, width: Math.max(...ends.map((end) => end.at.x + end.w)) - x, height: Math.max(...ends.map((end) => end.at.y + end.h)) - y };
  }, [map, layout, focused]);

  const togglePair = (id: string | null) => {
    setPanel(id === null || id === openPair ? null : { pair: id });
    setHot(null);
  };

  const needle = query.trim().toLowerCase();
  const { litNodes, litPairs } = useMemo(() => {
    const light = (pairs: MapPair[], more: string[] = []) => ({ litPairs: new Set(pairs.map((entry) => entry.id)), litNodes: new Set([...pairs.flatMap((entry) => [entry.a, entry.b]), ...more]) });
    if (pair) return light([pair]);
    if (needle) {
      const matches = (node: MapNode) => node.kind !== "satellite" && [node.name, ...(node.kind === "workload" ? node.services : [])].some((name) => name.toLowerCase().includes(needle));
      const found = new Set(map.nodes.filter(matches).map((node) => node.id));
      return { litPairs: new Set(map.pairs.filter((entry) => found.has(entry.a) || found.has(entry.b)).map((entry) => entry.id)), litNodes: found };
    }
    if (hot) return light(map.pairs.filter((entry) => entry.id === hot || entry.a === hot || entry.b === hot), [hot]);
    if (flow && flowNodes) return { litPairs: new Set(map.pairs.filter((entry) => entry.links.some((link) => isInFlow(link, flow.id))).map((entry) => entry.id)), litNodes: flowNodes };
    return { litNodes: undefined, litPairs: undefined };
  }, [map, needle, hot, pair, flow, flowNodes]);

  const nodes: MapCardNode[] = useMemo(
    () =>
      map.nodes.map((node): Node<MapCardNode["data"], "card"> => ({
        id: node.id,
        type: "card",
        position: layout.positions.get(node.id)!,
        width: sizeOf(node).w,
        height: sizeOf(node).h,
        data: {
          node,
          dimmed: litNodes !== undefined && !litNodes.has(node.id),
          active: node.id === hot || (pair !== undefined && (node.id === pair.a || node.id === pair.b)),
          href: node.kind !== "satellite" ? ROUTES.projectConnectionNode(projectRef, node.id, { flow: flow?.id }) : ROUTES.projectAccess(projectRef, { by: node.end.type === "database" ? "receiver" : "caller", of: node.end.key }),
          onHover: setHot,
        },
      })),
    [map, layout, litNodes, hot, pair, projectRef, flow],
  );

  const isLit = (entry: MapPair) => !litPairs || litPairs.has(entry.id);
  const openElement = (end: End) => {
    const home = homeOf(end);
    if (home !== undefined) router.push(ROUTES.projectConnectionNode(projectRef, home, { element: end.key, flow: flow?.id }));
  };

  if (map.nodes.length === 0) return <div className={styles.nothing}>{t("map.noWorkloads")}</div>;

  return (
    <ConnectionCanvas<MapCardNode>
      label={open ? t("map.inside", { name: open.name }) : t("map.label")}
      trail={open && { above: [{ id: "whole", name: t("detail.back"), href: ROUTES.projectConnections(projectRef, flow?.id) }], name: open.name }}
      size={layout}
      focus={focus}
      aside={focused ? PANEL_ASIDE : 0}
      nodes={nodes}
      nodeTypes={nodeTypes}
      onPaneClick={() => setPanel(null)}
      search={{
        value: query,
        onChange: (value) => {
          setQuery(value);
          setPanel(null);
        },
        placeholder: t("map.search"),
      }}
      tools={
        <>
          {LAYERS.map(({ id, mark }) => {
            const on = layers.has(id);
            return (
              <ToolButton
                key={id}
                on={on}
                onClick={() => {
                  setLayers(new Set(on ? [...layers].filter((layer) => layer !== id) : [...layers, id]));
                  setPanel(null);
                }}>
                <KindMark type={mark} size={13} />
                {t(`map.layer.${id}`)}
              </ToolButton>
            );
          })}
          <ToolButton on={flow !== undefined || panel === "flows"} onClick={() => setPanel(panel === "flows" ? null : "flows")}>
            <Route size={13} aria-hidden />
            {flow?.name ?? t("flows.button", { count: flows.length })}
          </ToolButton>
        </>
      }
      legend={
        <>
          {open && <span className={canvasStyles.legendOwn}>{t("map.legendOwn")}</span>}
          <span>{t("map.legendCalls")}</span>
          <span className={canvasStyles.legendDashed}>{t("map.legendEvents")}</span>
        </>
      }
      over={
        <>
          {edges.length === 0 && (
            <div className={styles.empty}>
              <span>
                <strong>{t("map.emptyTitle")}</strong>
                {t("map.emptyText")}
              </span>
              <Link href={ROUTES.projectAccess(projectRef)} className="cta-button medium-button">
                {t("map.emptyAction")}
              </Link>
            </div>
          )}
          {pair && <PairPanel graph={graph} open={open} pair={pair} names={[nameOf.get(pair.a)!, nameOf.get(pair.b)!]} onOpen={openElement} onClose={() => togglePair(null)} />}
          {panel === "flows" && <FlowPanel projectRef={projectRef} flows={flows} chosen={flow?.id} name={open?.name} onChoose={chooseFlow} onClose={() => setPanel(null)} />}
        </>
      }>
      <svg className={styles.lines} aria-hidden>
        <ArrowHeads id={marker} colors={LINE_COLORS} />
        {map.pairs.map((entry) => {
          const color = entry.id === openPair || entry.id === hot ? "lit" : entry.main ? "line" : "faint";
          // The layout may draw a line against its first direction: a cycle, or a callee left of its caller.
          const flipped = layout.positions.get(entry.a)!.x > layout.positions.get(entry.b)!.x;
          const atEnd = flipped ? entry.back : entry.forward;
          const atStart = flipped ? entry.forward : entry.back;
          return (
            <path
              key={entry.id}
              d={layout.routes.get(entry.id)!.path}
              className={isLit(entry) ? styles.line : `${styles.line} ${styles.lineDimmed}`}
              stroke={LINE_COLORS[color]}
              strokeWidth={entry.main ? 1.4 + Math.min(3, entry.links.length * 0.4) : 1.3}
              strokeDasharray={entry.eventsOnly ? "6 5" : undefined}
              markerEnd={atEnd ? `url(#${marker}-${color})` : undefined}
              markerStart={atStart ? `url(#${marker}-${color})` : undefined}
            />
          );
        })}
      </svg>
      {map.pairs
        .filter((entry) => entry.main)
        .map((entry) => {
          const { label } = layout.routes.get(entry.id)!;
          const shown = signs.get(entry.id)!;
          return (
            <button
              key={entry.id}
              type="button"
              className={["nopan", styles.pill, entry.id === openPair ? styles.pillActive : "", isLit(entry) ? "" : styles.dimmed].join(" ")}
              style={{ transform: `translate(-50%, -50%) translate(${label.x}px, ${label.y}px)` }}
              aria-expanded={entry.id === openPair}
              aria-label={`${t("map.pair", { a: nameOf.get(entry.a)!, b: nameOf.get(entry.b)! })}: ${shown.map((part) => part.text).join(", ")}`}
              onClick={() => togglePair(entry.id)}
              onMouseEnter={() => setHot(entry.id)}
              onMouseLeave={() => setHot(null)}>
              {shown.map((part) => (
                <span key={part.kind} className={`${styles.part} ${kindClass(part.kind)}`}>
                  {part.text}
                </span>
              ))}
            </button>
          );
        })}
    </ConnectionCanvas>
  );
}
