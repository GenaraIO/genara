"use client";

import { createContext, useContext } from "react";
import { Handle, Position, useNodeId } from "@xyflow/react";
import { Plus } from "lucide-react";
import { useT } from "@/i18n";
import type { Way } from "../partners";
import type { Point } from "../route";
import styles from "./ConnectHandle.module.scss";

/** Where a new connection starts: a card of the canvas, or one row of it. */
export type HandleStart = { node: string; row?: string; way: Way };

/** Asks what to connect with; `at` is the place on the screen. */
export const ConnectContext = createContext<((start: HandleStart, at: Point) => void) | undefined>(undefined);

/** What is under the pointer when a line is let go. */
export function dropTarget(event: MouseEvent | TouchEvent): { at: Point; node?: string; row?: string; onCanvas: boolean } {
  const point = "changedTouches" in event ? event.changedTouches[0]! : event;
  const at = { x: point.clientX, y: point.clientY };
  const element = document.elementFromPoint(at.x, at.y);
  const node = element?.closest<HTMLElement>(".react-flow__node")?.dataset.id;
  const row = element?.closest<HTMLElement>("[data-row]")?.dataset.row;
  return { at, ...(node ? { node } : {}), ...(row ? { row } : {}), onCanvas: !node && Boolean(element?.closest(".react-flow__pane, .react-flow__edges, .react-flow__viewport-portal")) };
}

type Props = {
  way: Way;
  /** Of an element that is gone there is nothing to connect: its lines still end here. */
  name?: string;
  /** The row it belongs to, on a card with several. */
  row?: string;
};

/** The plus on the side of a card: a click asks what to connect with, a drag draws the line there. */
export default function ConnectHandle({ way, name, row }: Props) {
  const t = useT("connection");
  const node = useNodeId();
  const open = useContext(ConnectContext);
  const label = t(way === "out" ? "connect.out" : "connect.in", { name: name ?? "" });
  return (
    <Handle id={row} type={way === "out" ? "source" : "target"} position={way === "out" ? Position.Right : Position.Left} className={`${styles.handle} ${row ? styles.inRow : ""} ${name === undefined ? styles.gone : ""}`} isConnectable={name !== undefined}>
      {open && node && name !== undefined && (
        <button
          type="button"
          aria-label={label}
          title={label}
          onClick={(event) => {
            event.stopPropagation();
            const { left, right, top } = event.currentTarget.getBoundingClientRect();
            open({ node, way, ...(row ? { row } : {}) }, { x: way === "out" ? right + 8 : left - 8, y: top - 12 });
          }}>
          <Plus size={13} aria-hidden />
        </button>
      )}
    </Handle>
  );
}
