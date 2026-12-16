import type { DatabaseKind } from "@genara-io/sdk-spec";
import { kindInfo } from "../../kinds";
import styles from "./KindMark.module.scss";

type Props = { kind: DatabaseKind; size?: "small" | "medium" | "large" };

/** The short mark of a database kind, tinted per kind; not an icon, so it stays text. */
export default function KindMark({ kind, size = "medium" }: Props) {
  const mark = kindInfo(kind).mark;
  return (
    <span className={`${styles.mark} ${styles[kind]} ${styles[size]}`} aria-hidden="true">
      {mark}
    </span>
  );
}
