"use client";

import { useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useT } from "@/i18n";
import type { ProjectRef } from "@/utils/routes";
import { ROUTES } from "@/utils/routes";
import { buildTree, callersOf, receiversOf, selectionOf, type AccessFilter, type AccessState, type By, type Level } from "../../graph/access";
import { useAccessDraft, useConnectionGraph, type ConnectionGraph } from "../../useConnectionGraph";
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
  return data ? <Access data={data} state={state} change={change} projectRef={projectRef} /> : <GraphState isError={isError} />;
}

const NO_FILTER: AccessFilter = { query: "", type: "all", onlyAllowed: false, onlyUnflowed: false };
const VIEWS = ["caller", "receiver", "matrix"] as const;

type AccessProps = { data: ConnectionGraph; state: AccessState; change: (changes: Record<string, Level>) => void; projectRef: ProjectRef };

function Access({ data: { graph }, state, change, projectRef }: AccessProps) {
  const t = useT("connection");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [matrix, setMatrix] = useState(false);
  const [filter, setFilter] = useState<AccessFilter>(NO_FILTER);
  const [treeQuery, setTreeQuery] = useState("");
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
    setFilter({ ...NO_FILTER, ...next });
    const url = ROUTES.projectAccess(projectRef, { by: view.by ?? by, of: view.of, unflowed: view.unflowed ?? onlyUnflowed });
    window.history.replaceState(null, "", `${pathname}${url.includes("?") ? url.slice(url.indexOf("?")) : ""}`);
  };

  if (graph.services.every((service) => service.elements.length === 0) && graph.outside.event.length === 0) return <p className={styles.nothing}>{t("access.noElements")}</p>;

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
            onSelect={(key) => go({ of: key }, { onlyAllowed: filter.onlyAllowed })}
          />
          {selection ? (
            <AccessList key={`${by} ${selection.key}`} graph={graph} state={state} by={by} selection={selection} filter={{ ...filter, onlyUnflowed }} onFilterChange={setFilter} onChange={change} />
          ) : (
            <p className={styles.nothing}>{t(onlyUnflowed ? "access.allInFlows" : "access.nothing")}</p>
          )}
        </div>
      )}
    </div>
  );
}
