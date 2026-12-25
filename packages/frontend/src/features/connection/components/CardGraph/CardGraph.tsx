"use client";

import { useCallback, useId, useMemo, useState, type MouseEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { NodeTypes } from "@xyflow/react";
import { useT } from "@/i18n";
import EditButton from "@/features/graph/components/EditButton";
import LegendKind from "@/features/graph/components/LegendKind";
import { canPartner, endsOfNode, hasWay, type Way } from "@/features/graph/partners";
import { targetOfNode } from "@/features/graph/target";
import { useAppRouter } from "@/utils/router";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { layoutGraph } from "@/features/graph/layout";
import { buildMap, type Layer, type MapNode, type MapPair } from "../../graph/map";
import { collectFlows, isInFlow, isUnflowed, LINK_KINDS, linksOf, nodeLookup, serviceKey, type Link as GraphLink, type LinkKind, type Scope } from "@/features/graph/model";
import { boundsOf, cardRoutes, type Box } from "@/features/graph/route";
import { useConnectionTrailStore } from "@/store/connectionTrailStore";
import type { ConnectionGraph } from "@/features/graph/useConnectionGraph";
import { useConnect } from "../Connect/useConnect";
import CreateFlowButton from "../ConnectionCanvas/CreateFlowButton";
import ConnectionCanvas, { LitFlow, ToolButton } from "../ConnectionCanvas/ConnectionCanvas";
import Unconnected from "../ConnectionCanvas/Unconnected";
import canvasStyles from "@/features/graph/components/canvas.module.scss";
import LinePanel from "../ConnectionCanvas/LinePanel";
import PickPanel from "../ConnectionCanvas/PickPanel";
import UnfinishedPanel from "../ConnectionCanvas/UnfinishedPanel";
import { PANEL_ASIDE } from "@/features/graph/components/Panel";
import { useFlowPick } from "../ConnectionCanvas/useFlowPick";
import { useLitFlow } from "../ConnectionCanvas/useLitFlow";
import { usePlaces } from "../ConnectionCanvas/usePlaces";
import { useTrail } from "../ConnectionCanvas/useTrail";
import { ArrowHeads, kindClass, KindMark, LINK_COLORS, UNFLOWED_COLOR } from "@/features/graph/components/KindMark";
import MapCard, { sizeOf, type MapCardNode } from "./MapCard";
import styles from "@/features/graph/components/cards.module.scss";

const nodeTypes: NodeTypes = { card: MapCard };
const LAYERS: { id: Layer; mark: "actor" | "event" | "database" }[] = [
  { id: "outside", mark: "actor" },
  { id: "events", mark: "event" },
  { id: "databases", mark: "database" },
];
const LINE_COLORS: Record<string, string> = { line: "var(--text-muted)", faint: "var(--border-hover)", lit: "var(--accent-primary)", unflowed: UNFLOWED_COLOR, ...LINK_COLORS };

const lacksFlow = (entry: MapPair): boolean => entry.links.some((link) => isUnflowed(link.edges));

type Sign = { kind: LinkKind; text: string }[];

/** How many calls of each kind run over the line. */
const signOf = ({ counts }: MapPair, t: ReturnType<typeof useT<"connection">>): Sign =>
  (["http", "rpc", "local", "tool", "event"] as const).filter((kind) => counts[kind] > 0).map((kind) => ({ kind, text: t(`count.${kind}`, { count: counts[kind] }) }));

/** About how wide a sign gets: its letters, a dot before each part and the space around them. */
const signWidth = (sign: Sign): number => (sign.length > 0 ? sign.reduce((sum, { text }) => sum + text.length * 6.6 + 20, 13) : 0);

const nameOf = (node: MapNode): string => ("end" in node ? node.end.label : node.name);
const searched = (node: MapNode): string[] => [nameOf(node), ...(node.kind === "workload" ? node.services : []), ...(node.kind === "element" && node.home ? [node.home] : [])];

const WAYS: Way[] = ["in", "out"];
const NONE_HIDDEN: readonly Layer[] = [];

type Props = { data: ConnectionGraph; projectId: string; projectRef: ProjectRef; open?: Scope };

/**
 * Who talks to whom: one line per pair, a line opens what is behind it, a card the node. The whole project by its
 * workloads and tools, one workload by its services, or one element, each with only what it talks to around it.
 */
export default function CardGraph({ data, projectId, projectRef, open }: Props) {
  const t = useT("connection");
  const marker = useId();
  const hidden = useConnectionTrailStore((state) => state.hidden[projectId]) ?? NONE_HIDDEN;
  const setHidden = useConnectionTrailStore((state) => state.setHidden);
  const layers: ReadonlySet<Layer> = useMemo(() => new Set(LAYERS.map((layer) => layer.id).filter((id) => !hidden.includes(id))), [hidden]);
  const trail = useTrail(projectId, data.graph, open);
  const [query, setQuery] = useState("");
  const [hot, setHot] = useState<string | null>(null);
  const [openPair, setOpenPair] = useState<string | null>(trail.view.line ?? null);
  const [flowId, chooseFlow] = useLitFlow();
  const places = usePlaces(projectId, open?.id ?? "whole");

  const router = useAppRouter();
  const unfinished = useSearchParams().get("unfinished") === "true" && !open;

  const { graph, edges, links, loose } = data;
  const element = open?.kind === "element" ? open.element : undefined;
  const flows = useMemo(() => collectFlows(open ? linksOf(graph, links, open) : links), [graph, links, open]);
  const flow = flows.find((entry) => entry.id === flowId);
  const map = useMemo(() => buildMap(graph, edges, links, layers, open, loose), [graph, edges, links, layers, open, loose]);
  const signs = useMemo(() => new Map(map.pairs.map((entry) => [entry.id, entry.main && !element ? signOf(entry, t) : []])), [map, element, t]);
  const layout = useMemo(
    () =>
      layoutGraph(
        map.nodes.map((node) => ({ id: node.id, ...sizeOf(node) })),
        map.pairs.map(({ id, a, b }) => ({ id, a, b, label: signWidth(signs.get(id)!) })),
        // The lines of one element fan out: the more they are, the more room they get.
        element && { column: Math.min(320, 120 + map.pairs.length * 5), row: 16 },
      ),
    [map, signs, element],
  );
  const boxes = useMemo(() => new Map(map.nodes.map((node): [string, Box] => [node.id, { ...(places.moved[node.id] ?? layout.positions.get(node.id)!), ...sizeOf(node) }])), [map, layout, places.moved]);
  // The layout knows ways around the cards; a line of a moved card goes straight there.
  const rerouted = useMemo(() => cardRoutes(boxes, map.pairs.filter((entry) => entry.a in places.moved || entry.b in places.moved)), [boxes, map, places.moved]);
  const routeOf = (entry: MapPair) => rerouted.get(entry.id) ?? layout.routes.get(entry.id)!;
  // What was just connected opens as soon as its line is drawn.
  const [made, setMade] = useState<ReadonlySet<string> | null>(null);
  const pair = map.pairs.find((entry) => entry.id === openPair) ?? (made ? map.pairs.find((entry) => entry.links.some((link) => link.edges.some((edge) => made.has(edge.key)))) : undefined);
  const names = useMemo(() => new Map(map.nodes.map((node) => [node.id, nameOf(node)])), [map]);

  // Also the node a call of the flow stays inside of.
  const flowNodes = useMemo(() => {
    if (!flow) return undefined;
    const inFlow = (link: GraphLink) => isInFlow(link, flow.id);
    return new Set([...map.pairs.filter((entry) => entry.links.some(inFlow)).flatMap((entry) => [entry.a, entry.b]), ...[...map.inner].filter(([, calls]) => calls.some(inFlow)).map(([id]) => id)]);
  }, [map, flow]);

  // What was chosen moves out from under the panel: the two ends of a line, or the way of a flow.
  const pairFlow = flow && pair?.links.some((link) => isInFlow(link, flow.id)) ? flow : undefined;
  const focused = !pair ? undefined : pairFlow ? flowNodes : new Set([pair.a, pair.b]);
  const focus = focused && pair && { key: pairFlow?.id ?? pair.id, ...boundsOf([...boxes].filter(([id]) => focused.has(id)).map(([, box]) => box)) };

  const openLine = (id: string | null) => {
    setMade(null);
    setOpenPair(id);
    trail.leave({ line: id });
  };
  const togglePair = (id: string | null) => {
    openLine(id === pair?.id ? null : id);
    setHot(null);
  };
  const pick = useFlowPick(projectId, data);
  const isChoosing = pick.isOn;
  const clickLine = (entry: MapPair, event: MouseEvent) => {
    if (!pick.isMeant(event)) return togglePair(entry.id);
    // The line that was open is the first of them.
    pick.toggle(!pick.isOn && pair && pair !== entry ? [...pair.links, ...entry.links] : entry.links);
    openLine(null);
  };
  const { pickedNodes, toggleNode, start: startPick } = pick;
  const openLinks = pair?.links;
  const pickNode = useCallback(
    (id: string) => {
      // The line that was open is the first of what is chosen.
      if (openLinks) startPick(openLinks);
      toggleNode(id);
      setMade(null);
      setOpenPair(null);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openLinks, projectId],
  );
  const connect = useConnect({
    projectId,
    data,
    at: (place, other) => pick.standing(({ node }) => node, { ends: endsOfNode(graph, place.node), name: names.get(place.node) ?? "" }, place, other, t("choose.group", { count: pick.nodes.length })),
    onMade: (keys) => (pick.isOn ? pick.add([...keys]) : setMade(keys)),
    onAsk: () => openLine(null),
  });
  const { drawing } = connect;

  const needle = query.trim().toLowerCase();
  const { litNodes, litPairs } = useMemo(() => {
    const light = (pairs: MapPair[], more: string[] = []) => ({ litPairs: new Set(pairs.map((entry) => entry.id)), litNodes: new Set([...pairs.flatMap((entry) => [entry.a, entry.b]), ...more]) });
    if (drawing) return light([], map.nodes.filter((node) => endsOfNode(graph, node.id).some((end) => canPartner(drawing, end) || drawing.ends.includes(end))).map((node) => node.id));
    if (pair && !pairFlow) return light([pair]);
    if (needle && !pair) {
      const found = new Set(map.nodes.filter((node) => searched(node).some((name) => name.toLowerCase().includes(needle))).map((node) => node.id));
      return { litPairs: new Set(map.pairs.filter((entry) => found.has(entry.a) || found.has(entry.b)).map((entry) => entry.id)), litNodes: found };
    }
    // While choosing, what is chosen and what is left to choose both stay in sight.
    if (hot && !pair && !isChoosing) return light(map.pairs.filter((entry) => entry.id === hot || entry.a === hot || entry.b === hot), [hot]);
    if (flow && flowNodes) return { litPairs: new Set(map.pairs.filter((entry) => entry.links.some((link) => isInFlow(link, flow.id))).map((entry) => entry.id)), litNodes: flowNodes };
    if (unfinished) {
      const nodeOf = nodeLookup(graph);
      const homes = [...graph.ends.values()].flatMap((end) => (loose.has(end.key) ? (nodeOf(end) ?? end.key) : []));
      return light(map.pairs.filter(lacksFlow), [...homes, ...graph.services.flatMap((service) => (loose.has(serviceKey(service.id)) ? service.workloadId : []))]);
    }
    return { litNodes: undefined, litPairs: undefined };
  }, [map, graph, loose, drawing, unfinished, needle, hot, pair, pairFlow, flow, flowNodes, isChoosing]);

  // Apart from the places, so a card on the move draws no other card again.
  const cards = useMemo(
    () =>
      new Map(
        map.nodes.map((node): [string, MapCardNode["data"]] => [
          node.id,
          {
            node,
            dimmed: litNodes !== undefined && !litNodes.has(node.id),
            active: node.id === hot || (pair !== undefined && (node.id === pair.a || node.id === pair.b)),
            href: ROUTES.projectConnectionNode(projectRef, node.id, flow?.id),
            edit: targetOfNode(graph, node.id),
            ways: WAYS.filter((way) => hasWay(endsOfNode(graph, node.id), way)),
            picked: pickedNodes.has(node.id),
            onHover: setHot,
            onPick: pickNode,
          },
        ]),
      ),
    [map, graph, litNodes, hot, pair, projectRef, flow, pickedNodes, pickNode],
  );
  const nodes = useMemo(
    () => [...boxes].map(([id, { x, y, w, h }]): MapCardNode => ({ id, type: "card", position: { x, y }, zIndex: id in places.moved ? 1 : 0, width: w, height: h, measured: { width: w, height: h }, data: cards.get(id)! })),
    [boxes, cards, places.moved],
  );

  const directionsOf = ({ a, b, forward, back }: MapPair) =>
    [
      { from: a, to: b, links: forward },
      { from: b, to: a, links: back },
    ].flatMap(({ from, to, links: calls }) => {
      const first = calls[0];
      if (!first) return [];
      const verb = first.kind === "database" ? "pair.uses" : first.to.type === "event" ? "pair.sends" : first.from.type === "cronJob" || first.from.type === "event" ? "pair.starts" : "pair.calls";
      return [{ label: t(verb, { a: names.get(from)!, b: names.get(to)! }), links: calls }];
    });

  const isLit = (entry: MapPair) => !litPairs || litPairs.has(entry.id);

  if (map.nodes.length === 0) return <div className={styles.nothing}>{t("map.noWorkloads")}</div>;

  const accessHref = ROUTES.projectAccess(projectRef, element && { by: element.type === "database" ? "receiver" : "caller", of: element.key });
  const own = element && boxes.get(element.key);
  return (
    <ConnectionCanvas<MapCardNode>
      label={!open ? t("map.label") : element ? t("element.label", { name: element.label }) : t("map.inside", { name: open.name })}
      projectRef={projectRef}
      open={open}
      trail={trail}
      flowId={flow?.id}
      size={layout}
      bounds={boundsOf(boxes.values())}
      focus={focus}
      anchor={own && own.y + own.h / 2}
      actions={
        open && (
          <>
            <EditButton target={targetOfNode(graph, open.id)} name={open.name} labelled />
            <CreateFlowButton projectId={projectId} projectRef={projectRef} data={data} open={open} />
          </>
        )
      }
      aside={focused || unfinished || pick.isOn || connect.isAsking ? PANEL_ASIDE : 0}
      nodes={nodes}
      nodeTypes={nodeTypes}
      places={places}
      connect={connect}
      chosen={pick.nodes.length}
      onBack={pick.stop}
      onPaneClick={() => togglePair(null)}
      search={{
        value: query,
        onChange: (value) => {
          setQuery(value);
          openLine(null);
        },
        placeholder: t("map.search"),
      }}
      tools={
        <>
          {element && <Link href={accessHref}>{t("detail.edit")}</Link>}
          {!element &&
            LAYERS.map(({ id, mark }) => {
              const on = layers.has(id);
              return (
                <ToolButton
                  key={id}
                  on={on}
                  onClick={() => {
                    setHidden(projectId, on ? [...hidden, id] : hidden.filter((layer) => layer !== id));
                    openLine(null);
                  }}>
                  <KindMark type={mark} size={13} />
                  {t(`map.layer.${id}`)}
                </ToolButton>
              );
            })}
          {flow && <LitFlow name={flow.name} onClear={() => chooseFlow()} />}
        </>
      }
      legend={
        <>
          {open?.kind === "workload" && <span className={canvasStyles.legendOwn}>{t("map.legendOwn")}</span>}
          {element ? (
            LINK_KINDS.filter((kind) => map.pairs.some((entry) => entry.links.some((link) => link.kind === kind))).map((kind) => <LegendKind key={kind} kind={kind} />)
          ) : (
            <>
              <span>{t("map.legendCalls")}</span>
              <span className={canvasStyles.legendDashed}>{t("map.legendEvents")}</span>
            </>
          )}
          {map.pairs.some(lacksFlow) && <span className={canvasStyles.legendUnflowed}>{t("list.unflowed")}</span>}
        </>
      }
      over={
        <>
          {pick.isOn && !connect.isAsking && <PickPanel projectId={projectId} projectRef={projectRef} edges={edges} pick={pick} />}
          {unfinished && !pair && !pick.isOn && !connect.isAsking && <UnfinishedPanel projectId={projectId} data={data} projectRef={projectRef} onClose={() => router.push(ROUTES.projectConnections(projectRef, flow?.id))} />}
          {!unfinished && !pick.isOn && (edges.length === 0 || (element && map.pairs.length === 0)) && (
            <Unconnected projectId={projectId} projectRef={projectRef} title={t(element ? "element.empty" : "map.emptyTitle")} accessHref={accessHref} data={data} open={open} />
          )}
          {pair && !pick.isOn && (
            <LinePanel projectRef={projectRef} title={t("map.pair", { a: names.get(pair.a)!, b: names.get(pair.b)! })} directions={directionsOf(pair)} flowId={flow?.id} onFlow={chooseFlow} onChoose={() => {
              pick.start(pair.links);
              openLine(null);
            }} onClose={() => togglePair(null)} />
          )}
        </>
      }>
      <svg className={styles.lines} aria-hidden>
        <ArrowHeads id={marker} colors={LINE_COLORS} />
        {map.pairs.filter((entry) => pick.has(entry.links)).map((entry) => (
          <path key={entry.id} d={routeOf(entry).path} className={styles.picked} />
        ))}
        {map.pairs.map((entry) => {
          // Between two elements there is one call, so the line shows how it travels.
          const color = entry.id === pair?.id || entry.id === hot ? "lit" : lacksFlow(entry) ? "unflowed" : element ? entry.links[0]!.kind : entry.main ? "line" : "faint";
          // The layout may draw a line against its first direction: a cycle, or a callee left of its caller.
          const flipped = !rerouted.has(entry.id) && layout.positions.get(entry.a)!.x > layout.positions.get(entry.b)!.x;
          const [atStart, atEnd] = flipped ? [entry.forward, entry.back] : [entry.back, entry.forward];
          return (
            <path
              key={entry.id}
              d={routeOf(entry).path}
              className={isLit(entry) ? styles.line : `${styles.line} ${styles.lineDimmed}`}
              stroke={LINE_COLORS[color]}
              strokeWidth={entry.main ? 1.4 + Math.min(3, entry.links.length * 0.4) : 1.3}
              strokeDasharray={entry.eventsOnly ? "6 5" : undefined}
              markerEnd={atEnd.length > 0 ? `url(#${marker}-${color})` : undefined}
              markerStart={atStart.length > 0 ? `url(#${marker}-${color})` : undefined}
            />
          );
        })}
        {map.pairs.map((entry) => (
          <path key={entry.id} d={routeOf(entry).path} className={styles.hit} data-line={entry.id} onClick={(event) => clickLine(entry, event)} onMouseEnter={() => setHot(entry.id)} onMouseLeave={() => setHot(null)} />
        ))}
      </svg>
      {map.pairs.map((entry) => {
        const shown = signs.get(entry.id)!;
        if (shown.length === 0) return null;
        const { label } = routeOf(entry);
        return (
          <button
            key={entry.id}
            type="button"
            className={["nopan", styles.pill, entry.id === pair?.id || pick.has(entry.links) ? styles.pillActive : "", isLit(entry) ? "" : styles.dimmed].join(" ")}
            style={{ transform: `translate(-50%, -50%) translate(${label.x}px, ${label.y}px)` }}
            {...(pick.isOn ? { "aria-pressed": pick.has(entry.links) } : { "aria-expanded": entry.id === pair?.id })}
            aria-label={`${t("map.pair", { a: names.get(entry.a)!, b: names.get(entry.b)! })}: ${shown.map((part) => part.text).join(", ")}`}
            onClick={(event) => clickLine(entry, event)}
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
