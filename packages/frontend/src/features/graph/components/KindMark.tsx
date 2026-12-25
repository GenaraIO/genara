"use client";

import { Box, Clock, Code, Cog, Cylinder, User, Wrench, Zap, type LucideIcon } from "lucide-react";
import type { ElementTypeName } from "@core/schemas/flow";
import { useT } from "@/i18n";
import { LINK_KINDS, ownName, splitEndpoint, type End, type LinkKind } from "../model";
import styles from "./kinds.module.scss";

export const KIND_ICON: Record<ElementTypeName, LucideIcon> = {
  endpoint: Code,
  function: Cog,
  event: Zap,
  cronJob: Clock,
  database: Cylinder,
  externalTool: Wrench,
  actor: User,
};

const MARK: Record<ElementTypeName | "service", string | undefined> = {
  service: styles.markService,
  endpoint: styles.markEndpoint,
  function: styles.markFunction,
  event: styles.markEvent,
  cronJob: styles.markCronJob,
  database: styles.markDatabase,
  externalTool: styles.markExternalTool,
  actor: styles.markActor,
};

const METHOD: Record<string, string | undefined> = {
  GET: styles.methodGet,
  POST: styles.methodPost,
  PUT: styles.methodPut,
  PATCH: styles.methodPatch,
  DELETE: styles.methodDelete,
};

export const LINK_COLORS = Object.fromEntries(LINK_KINDS.map((kind) => [kind, `var(--link-${kind})`])) as Record<LinkKind, string>;

/** Of a line with a connection no flow shows, however it travels. */
export const UNFLOWED_COLOR = "var(--color-amber)";

/** The class that puts the colour of a way to call into `--kind`. */
export const kindClass = (kind: LinkKind): string => styles[kind] ?? "";

/** The icon of a kind of element, or of a service. */
export function KindMark({ type, size = 14 }: { type: ElementTypeName | "service"; size?: number }) {
  const t = useT("connection");
  const Icon = type === "service" ? Box : KIND_ICON[type];
  return (
    <span className={`${styles.mark} ${MARK[type]}`}>
      <Icon size={size} strokeWidth={1.8} {...(type === "service" ? { "aria-hidden": true } : { "aria-label": t(`kind.${type}`) })} />
    </span>
  );
}

/** An endpoint shows its method, any other element its icon. */
export function EndMark({ end, size }: { end: End; size?: number }) {
  if (end.type !== "endpoint") return <KindMark type={end.type} size={size} />;
  const { method } = splitEndpoint(end.label);
  return <span className={`${styles.mark} ${styles.method} ${METHOD[method] ?? styles.markEndpoint}`}>{method}</span>;
}

const MONO = new Set<ElementTypeName>(["endpoint", "event"]);

/** The name of an element; an endpoint beside its method shows the path alone, an operation beside its tool (`own`) the name it has there. */
export function EndName({ end, whole = false, own = false }: { end: End; whole?: boolean; own?: boolean }) {
  return (
    <span className={`${styles.name} ${MONO.has(end.type) ? styles.mono : ""}`} title={end.label}>
      {end.type === "endpoint" && !whole ? splitEndpoint(end.label).path : own ? ownName(end) : end.label}
    </span>
  );
}

/** Arrow heads in the colours of the lines; a marker cannot take the colour of its line in every browser. */
export function ArrowHeads({ id, colors }: { id: string; colors: Record<string, string> }) {
  return (
    <defs>
      {Object.entries(colors).map(([name, color]) => (
        <marker key={name} id={`${id}-${name}`} viewBox="0 0 10 10" refX={9} refY={5} markerWidth={9} markerHeight={9} markerUnits="userSpaceOnUse" orient="auto-start-reverse">
          <path d="M0 0.5 L9 5 L0 9.5 z" fill={color} />
        </marker>
      ))}
    </defs>
  );
}
