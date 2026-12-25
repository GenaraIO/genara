"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import type { ReactFlowProps } from "@xyflow/react";
import { connectionIdOf } from "@genara-io/model";
import type { SetManyConnectionsRequest } from "@core/schemas/connection";
import { ElementPicker } from "@/features/element";
import { dropTarget, type HandleStart } from "@/features/graph/components/ConnectHandle";
import { pairKey, type End } from "@/features/graph/model";
import { hasWay, pairOf, pairsBetween, type Anchor } from "@/features/graph/partners";
import type { Point } from "@/features/graph/route";
import type { ConnectionGraph } from "@/features/graph/useConnectionGraph";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useConnectionMutations } from "../../hooks";
import ConnectPanel, { type Side } from "./ConnectPanel";

/** A card of the canvas, or one row of it. */
export type Place = { node: string; row?: string };
/** What a place stands for; `isChosen` when every element of it is meant, and none of them asked for. */
export type Standing = { ends: readonly End[]; name: string; isChosen?: boolean };
type Named = Anchor & Standing;
type Pair = { from: End; to: End };

type Options = {
  projectId: string;
  data: ConnectionGraph;
  /** The elements a place stands for, and what it is called; `other` is the place across, once it is known. */
  at: (place: Place, other?: Place) => Standing | undefined;
  /** The connections were made, or were there already. */
  onMade: (keys: ReadonlySet<string>) => void;
  /** Something is asked on the right: what stood there makes room. */
  onAsk: () => void;
};

export type Connecting = {
  /** What a line is being drawn from: only what it may end on stays lit. */
  drawing?: Anchor;
  isAsking: boolean;
  ask: (start: HandleStart, at: Point) => void;
  canvas: Pick<ReactFlowProps, "onConnectStart" | "onConnectEnd" | "isValidConnection">;
  over: ReactNode;
};

/** Connects two things on the graph: from the plus of a card, or by a line drawn to another card or into the open. */
export function useConnect({ projectId, data: { graph, edges }, at, onMade, onAsk }: Options): Connecting {
  const t = useT("connection");
  const { setMany } = useConnectionMutations(projectId);
  const [drawing, setDrawing] = useState<Anchor>();
  const [picking, setPicking] = useState<{ anchor: Named; at: Point } | null>(null);
  const [asked, setAsked] = useState<{ from: Side; to: Side } | null>(null);
  const known = useMemo(() => new Set(edges.map((edge) => edge.key)), [edges]);

  const anchorOf = (place: Place, way: Anchor["way"], other?: Place): Named | undefined => {
    const found = at(place, other);
    return found && hasWay(found.ends, way) ? { ...found, way } : undefined;
  };

  const make = async (pairs: Pair[], access?: "read" | "readwrite") => {
    const missing = pairs.filter(({ from, to }) => !known.has(pairKey(from, to)));
    const keys = new Set(pairs.map(({ from, to }) => pairKey(from, to)));
    if (missing.length === 0) {
      onMade(keys);
      return;
    }
    const set: SetManyConnectionsRequest["set"] = missing.map(({ from, to }) => ({ from: from.ref, to: to.ref, ...(to.type === "database" ? { access: access ?? "read" } : {}) }));
    try {
      await setMany.mutateAsync({ data: { set } });
      setAsked(null);
      onMade(keys);
      toast.success(translate("connection", "connect.done", { count: missing.length }), {
        action: {
          label: translate("connection", "connect.undo"),
          onClick: () => setMany.mutate({ data: { remove: missing.map(({ from, to }) => connectionIdOf(from.ref, to.ref)) } }, { onError: (e) => toast.error(apiErrorMessage(e, "ERR_CLIENT_CONNECTION_SAVE_FAILED")) }),
        },
      });
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_CONNECTION_SAVE_FAILED"));
    }
  };

  /** Two elements are connected at once. Where one side is a whole group, or a database asks how far the access goes, it is asked first. */
  const propose = (own: Named, other: Standing) => {
    const sideOf = ({ name, ends, isChosen }: Standing): Side => ({ name, ends, isChosen: isChosen || ends.length === 1 });
    const { from, to } = pairOf(sideOf(own), sideOf(other), own.way);
    const pairs = pairsBetween(from.ends, to.ends);
    if (pairs.length === 0) {
      toast.error(t("connect.impossible", { from: from.name, to: to.name }));
      return;
    }
    if (from.isChosen && to.isChosen && pairs.every((pair) => pair.to.type !== "database" || known.has(pairKey(pair.from, pair.to)))) void make(pairs);
    else {
      onAsk();
      setAsked({ from, to });
    }
  };

  const ask = ({ way, ...place }: HandleStart, point: Point) => {
    const anchor = anchorOf(place, way);
    if (anchor) setPicking({ anchor, at: point });
  };
  const closePicker = useCallback(() => setPicking(null), []);

  return {
    drawing,
    isAsking: asked !== null,
    ask,
    canvas: {
      onConnectStart: (_, { nodeId, handleId, handleType }) => {
        if (nodeId) setDrawing(anchorOf({ node: nodeId, ...(handleId ? { row: handleId } : {}) }, handleType === "source" ? "out" : "in"));
      },
      onConnectEnd: (event, { fromHandle }) => {
        setDrawing(undefined);
        if (!fromHandle) return;
        const { at: point, node, row, onCanvas } = dropTarget(event);
        const start: Place = { node: fromHandle.nodeId, ...(fromHandle.id ? { row: fromHandle.id } : {}) };
        const end: Place | undefined = node ? { node, ...(row ? { row } : {}) } : undefined;
        const own = anchorOf(start, fromHandle.type === "source" ? "out" : "in", end);
        if (!own) return;
        if (onCanvas) setPicking({ anchor: own, at: point });
        if (!end || (end.node === start.node && end.row === start.row)) return;
        const other = at(end, start);
        if (other) propose(own, other);
      },
      // The card decides where a line ends, not the handle it is near.
      isValidConnection: () => false,
    },
    over: (
      <>
        {asked && <ConnectPanel from={asked.from} to={asked.to} known={known} isBusy={setMany.isPending} onConnect={(pairs, access) => void make(pairs, access)} onClose={() => setAsked(null)} />}
        {picking && (
          <ElementPicker
            projectId={projectId}
            graph={graph}
            edges={edges}
            title={t(picking.anchor.way === "out" ? "connect.after" : "connect.before", { name: picking.anchor.name })}
            anchor={picking.anchor}
            onlyNew
            at={picking.at}
            submitLabel={(count) => t("connect.submit", { count })}
            onPick={(ends) => propose(picking.anchor, { ends, name: ends.length === 1 ? ends[0]!.label : t("connect.several", { count: ends.length }), isChosen: true })}
            onClose={closePicker}
          />
        )}
      </>
    ),
  };
}
