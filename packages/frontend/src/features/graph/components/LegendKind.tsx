"use client";

import { useT } from "@/i18n";
import type { LinkKind } from "../model";
import styles from "./canvas.module.scss";
import { kindClass } from "./KindMark";

/** A way to call, in the colour its lines have. */
export default function LegendKind({ kind }: { kind: LinkKind }) {
  const t = useT("connection");
  return <span className={`${kindClass(kind)} ${kind === "event" ? styles.legendDashed : ""}`}>{t(`link.${kind}`)}</span>;
}
