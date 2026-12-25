"use client";

import { useAccessDraft } from "../../useAccessDraft";
import { useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { refKey } from "@genara-io/model";
import { NewElementMenu, type NewElement } from "@/features/element";
import { useT } from "@/i18n";
import type { ElementTypeName } from "@core/schemas/flow";
import type { ProjectRef } from "@/utils/routes";
import { ROUTES } from "@/utils/routes";
import { buildTree, callersOf, receiversOf, selectionOf, type AccessFilter, type AccessState, type By, type Level } from "../../graph/access";
import { useConnectionGraph, type ConnectionGraph } from "@/features/graph/useConnectionGraph";
import GraphState from "../ConnectionsFrame/GraphState";
import AccessList from "./AccessList";
import AccessMatrix from "./AccessMatrix";
import AccessTree from "./AccessTree";
import styles from "./AccessScreen.module.scss";

type Props = { projectId: string; projectRef: ProjectRef };

/** Who may call, read or start what: by caller, by receiver or as a matrix. Ticks are collected and saved together. */
export default function AccessScreen({ projectId, projectRef }: Props) {
  const { data, isError } = useConnectionGraph(projectId);
  const { state, change } = useAccessDraft(projectId, data);
  return data ? <Access data={data} state={state} change={change} projectId={projectId} projectRef={projectRef} /> : <GraphState isError={isError} />;
}

const NO_FILTER: AccessFilter = { query: "", type: "all", onlyAllowed: false, onlyUnflowed: false };
const VIEWS = ["caller", "receiver", "matrix"] as const;
const ELEMENTS: ElementTypeName[] = ["endpoint", "function", "event", "database", "externalTool", "actor", "cronJob"];
/** Without one of these there is nothing to allow. */
const FIRST_ELEMENTS: ElementTypeName[] = ["endpoint", "function", "event"];
/** The kinds that stand on one side only. */
const ONLY_SIDE: Partial<Record<ElementTypeName, By>> = { database: "receiver", actor: "caller", cronJob: "caller" };

type AccessProps = { data: ConnectionGraph; state: AccessState; change: (changes: Record<string, Level>) => void; projectId: string; projectRef: ProjectRef };

function Access({ data: { graph }, state, change, projectId, projectRef }: AccessProps) {
  const t = useT("connection");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [matrix, setMatrix] = useState(false);
  const [filter, setFilter] = useState<AccessFilter>(NO_FILTER);
  const [treeQuery, setTreeQuery] = useState("");
  /** The element created here last, which comes into view. */
  const [created, setCreated] = useState<string>();
  // What is chosen is in the address: the graph and the matrix lead here, and the page can be sent to someone.
  const by: By = searchParams.get("by") === "receiver" ? "receiver" : "caller";
  const onlyUnflowed = searchParams.get("unflowed") === "true";
  const requested = searchParams.get("of") ?? "";

  const sections = useMemo(() => buildTree(graph, state, by, { query: treeQuery, onlyUnflowed }), [graph, state, by, treeQuery, onlyUnflowed]);
  const everything = useMemo(() => buildTree(graph, state, by, { query: "", onlyUnflowed }), [graph, state, by, onlyUnflowed]);
  const selection = useMemo(() => {
    const fits = (key: string) => {
      const found = selectionOf(graph, key);
      if (!found || !(found.service || (by === "caller" ? callersOf(graph) : receiversOf(graph)).some((end) => end.key === key))) return undefined;
      return found;
    };
    // Nothing chosen: a service first, it says the most.
    const first = (everything.find((section) => section.id === "services") ?? everything[0])?.rows[0]?.key;
    return fits(requested) ?? (first ? fits(first) : undefined);
  }, [graph, by, requested, everything]);

  const go = (view: { by?: By; of?: string; unflowed?: boolean }, next: Partial<AccessFilter> = {}) => {
    setMatrix(false);
    setCreated(undefined);
    setFilter({ ...NO_FILTER, ...next });
    const url = ROUTES.projectAccess(projectRef, { by: view.by ?? by, of: view.of, unflowed: view.unflowed ?? onlyUnflowed });
    window.history.replaceState(null, "", `${pathname}${url.includes("?") ? url.slice(url.indexOf("?")) : ""}`);
  };

  // What was created opens, on the side it can stand on, ready to be given access.
  const openCreated = (element: NewElement) => {
    const key = refKey(element);
    setTreeQuery("");
    go({ by: ONLY_SIDE[element.type] ?? by, of: key, unflowed: false });
    setCreated(key);
  };
  const createMenu = (types: ElementTypeName[]) => <NewElementMenu projectId={projectId} label={t("create.open")} types={types} onCreated={openCreated} />;

  if (graph.services.every((service) => service.elements.length === 0) && graph.outside.event.length === 0)
    return (
      <div className={styles.nothing}>
        <p>{t("access.noElements")}</p>
        {createMenu(FIRST_ELEMENTS)}
      </div>
    );

  const view = matrix ? "matrix" : by;
  return (
    <div className={styles.access}>
      <div className={styles.bar}>
        <div className={styles.chips} role="group" aria-label={t("by.label")}>
          {VIEWS.map((entry) => (
            <button
              key={entry}
              type="button"
              className={entry === view ? styles.chipActive : undefined}
              aria-pressed={entry === view}
              onClick={() => (entry === "matrix" ? setMatrix(true) : go({ by: entry, of: requested }))}>
              {t(`by.${entry}`)}
            </button>
          ))}
        </div>
        <p>{t(matrix ? "by.matrixRule" : "by.rule")}</p>
        {createMenu(ELEMENTS)}
      </div>
      {matrix ? (
        <AccessMatrix graph={graph} state={state} onOpen={go} />
      ) : (
        <div className={styles.columns}>
          <AccessTree
            sections={sections}
            by={by}
            query={treeQuery}
            onQueryChange={setTreeQuery}
            selected={selection?.key}
            selectedService={selection?.end?.serviceId ?? selection?.service?.id}
            created={created}
            onSelect={(key) => go({ of: key }, { onlyAllowed: filter.onlyAllowed })}
          />
          {selection ? (
            <AccessList
              key={`${by} ${selection.key}`}
              projectId={projectId}
              graph={graph}
              state={state}
              by={by}
              selection={selection}
              filter={{ ...filter, onlyUnflowed }}
              created={created}
              onFilterChange={setFilter}
              onChange={change}
              onCreated={(key) => {
                go({ of: selection.key, unflowed: false });
                setCreated(key);
              }}
            />
          ) : (
            <p className={styles.nothing}>{t(onlyUnflowed ? "access.allInFlows" : "access.nothing")}</p>
          )}
        </div>
      )}
    </div>
  );
}
