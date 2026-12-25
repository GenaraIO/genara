"use client";

import { ArrowRight } from "lucide-react";
import { Checkbox } from "@/components/ui";
import { EndMark, EndName } from "@/features/graph/components/KindMark";
import type { Edge } from "@/features/graph/model";
import styles from "./UnfinishedPanel.module.scss";

/** One connection to take into a flow or not. */
export default function EdgeChoice({ edge, checked, onChange }: { edge: Edge; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className={styles.edge}>
      <Checkbox.Input checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <Checkbox.Indicator />
      <span className={styles.ends}>
        <span>
          <EndMark end={edge.from} size={13} />
          <EndName end={edge.from} />
        </span>
        <span>
          <ArrowRight size={12} aria-hidden />
          <EndMark end={edge.to} size={13} />
          <EndName end={edge.to} />
        </span>
      </span>
    </label>
  );
}
