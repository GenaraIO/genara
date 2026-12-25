"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { UNFINISHED_REASONS } from "@genara-io/model";
import { Checkbox } from "@/components/ui";
import { IntoFlow, seedOfEdges } from "@/features/flow";
import styles from "@/features/graph/components/canvas.module.scss";
import { EndMark, EndName } from "@/features/graph/components/KindMark";
import Panel from "@/features/graph/components/Panel";
import PanelEnd from "@/features/graph/components/PanelEnd";
import { homeLookup, serviceKey, type Edge } from "@/features/graph/model";
import type { ConnectionGraph } from "@/features/graph/useConnectionGraph";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import own from "./UnfinishedPanel.module.scss";

type Props = { projectId: string; projectRef: ProjectRef; data: ConnectionGraph; onClose: () => void };

/** Everything that is not thought through yet, in one place: what nothing is connected to, and the connections no flow explains. */
export default function UnfinishedPanel({ projectId, projectRef, data: { graph, edges, loose }, onClose }: Props) {
  const t = useT("connection");
  const homeOf = useMemo(() => homeLookup(graph), [graph]);
  const unflowed = useMemo(() => edges.filter((edge) => edge.flows.length === 0), [edges]);
  // By who calls, as one flow mostly tells what one part of the project does.
  const callers = useMemo(() => {
    const groups = new Map<string, Edge[]>();
    for (const edge of unflowed) {
      const name = homeOf(edge.from) ?? edge.from.label;
      groups.set(name, [...(groups.get(name) ?? []), edge]);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b));
  }, [unflowed, homeOf]);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const chosen = unflowed.filter((edge) => picked.has(edge.id));
  const toggle = (ids: string[], on: boolean) => setPicked((before) => new Set(on ? [...before, ...ids] : [...before].filter((id) => !ids.includes(id))));

  const entries = [
    ...graph.services.map((service) => ({ key: serviceKey(service.id), item: service })),
    ...[...graph.ends.values()].map((end) => ({ key: end.key, item: end })),
  ];
  return (
    <Panel
      title={t("page.unfinished", { count: loose.size + unflowed.length })}
      label={t("loose.label")}
      closeLabel={t("pair.close")}
      onClose={onClose}
      foot={
        unflowed.length > 0 && (
          <>
            <span className={own.chosen}>{t(chosen.length > 0 ? "unflowed.chosen" : "unflowed.choose", { count: chosen.length })}</span>
            <IntoFlow projectId={projectId} projectRef={projectRef} seed={seedOfEdges(chosen)} disabled={chosen.length === 0} />
          </>
        )
      }>
      {loose.size + unflowed.length === 0 && <p className={own.hint}>{t("loose.none")}</p>}
      {loose.size > 0 && (
        <section>
          <h2>{t("loose.title", { count: loose.size })}</h2>
          <p className={own.hint}>{t("loose.hint")}</p>
        </section>
      )}
      {UNFINISHED_REASONS.map((reason) => {
        const found = entries.filter(({ key }) => loose.get(key) === reason);
        if (found.length === 0) return null;
        return (
          <section key={reason}>
            <h3>
              {t(`loose.group.${reason}`)} · {found.length}
            </h3>
            <div className={styles.call}>
              {found.map(({ key, item }) => ("key" in item ? <PanelEnd key={key} end={item} home={homeOf(item)} projectRef={projectRef} /> : <PanelEnd key={key} service={item} projectRef={projectRef} />))}
            </div>
          </section>
        );
      })}
      {unflowed.length > 0 && (
        <section>
          <h2>{t("unflowed.title", { count: unflowed.length })}</h2>
          <p className={own.hint}>
            {t("unflowed.hint")} <Link href={ROUTES.projectAccess(projectRef, { unflowed: true })}>{t("unflowed.access")}</Link>
          </p>
          {callers.map(([name, group]) => {
            const ids = group.map((edge) => edge.id);
            const on = ids.filter((id) => picked.has(id)).length;
            return (
              <details key={name} className={own.group} open={callers.length === 1 || undefined}>
                <summary>
                  <ChevronRight size={13} aria-hidden />
                  <span className={styles.names}>{name}</span>
                  <span className={own.count}>{group.length}</span>
                  <Checkbox>
                    <Checkbox.Input checked={on === ids.length} indeterminate={on > 0 && on < ids.length} aria-label={t("pick.wholeOf", { name })} onChange={() => toggle(ids, on < ids.length)} />
                    <Checkbox.Indicator />
                  </Checkbox>
                </summary>
                {group.map((edge) => (
                  <label key={edge.id} className={own.edge}>
                    <Checkbox.Input checked={picked.has(edge.id)} onChange={(event) => toggle([edge.id], event.target.checked)} />
                    <Checkbox.Indicator />
                    <span className={own.ends}>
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
                ))}
              </details>
            );
          })}
        </section>
      )}
    </Panel>
  );
}
