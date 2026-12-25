"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { NodeChange } from "@xyflow/react";
import type { Point } from "@/features/graph/route";

export type Places = {
  /** Where the cards stand that were moved by hand. */
  moved: Readonly<Record<string, Point>>;
  onNodesChange: (changes: NodeChange[]) => void;
  /** Puts every card back where the picture places it. */
  arrange: () => void;
  /** Counts how often that happened. */
  round: number;
};

const NONE: Places["moved"] = {};
const isPoint = (value: unknown): value is Point => typeof value === "object" && value !== null && "x" in value && "y" in value && Number.isFinite(value.x) && Number.isFinite(value.y);

function read(key: string): Places["moved"] {
  if (typeof window === "undefined") return NONE;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? "{}") as unknown;
    return typeof parsed === "object" && parsed !== null ? Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, Point] => isPoint(entry[1]))) : NONE;
  } catch {
    return NONE;
  }
}

/** The places of the cards of one picture, kept in the browser. */
export function usePlaces(projectId: string, picture: string): Places {
  const key = `genara-connections:${projectId}:${picture}`;
  const [{ moved, dragging }, setState] = useState(() => ({ moved: read(key), dragging: false }));
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (dragging) return;
    try {
      if (Object.keys(moved).length > 0) window.localStorage.setItem(key, JSON.stringify(moved));
      else window.localStorage.removeItem(key);
    } catch {
      // Private mode or full quota: the places just do not survive reloads.
    }
  }, [key, moved, dragging]);

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    const places = changes.flatMap((change) => (change.type === "position" ? [change] : []));
    if (places.length === 0) return;
    setState((before) => ({
      moved: { ...before.moved, ...Object.fromEntries(places.flatMap(({ id, position }) => (position ? [[id, position]] : []))) },
      dragging: places.some((change) => change.dragging),
    }));
  }, []);
  const arrange = useCallback(() => {
    setState({ moved: NONE, dragging: false });
    setRound((before) => before + 1);
  }, []);
  return useMemo(() => ({ moved, onNodesChange, arrange, round }), [moved, onNodesChange, arrange, round]);
}
