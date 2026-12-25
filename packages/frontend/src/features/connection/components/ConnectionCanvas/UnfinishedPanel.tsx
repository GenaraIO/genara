"use client";

import { serviceKey } from "@/features/graph/model";
import { useT } from "@/i18n";
import type { ProjectRef } from "@/utils/routes";
import { UNFINISHED_REASONS } from "@genara-io/model";
import type { LooseEnds } from "@/features/graph/loose";
import { homeLookup, type Graph } from "@/features/graph/model";
import styles from "@/features/graph/components/canvas.module.scss";
import Panel from "@/features/graph/components/Panel";
import PanelEnd from "@/features/graph/components/PanelEnd";

type Props = { graph: Graph; loose: LooseEnds; projectRef: ProjectRef; onClose: () => void };

/** Everything that looks forgotten, by what is missing. Each leads to its page, where it can be connected. */
export default function UnfinishedPanel({ graph, loose, projectRef, onClose }: Props) {
  const t = useT("connection");
  const homeOf = homeLookup(graph);
  const entries = [
    ...graph.services.map((service) => ({ key: serviceKey(service.id), item: service })),
    ...[...graph.ends.values()].map((end) => ({ key: end.key, item: end })),
  ];
  return (
    <Panel title={t("page.unfinished", { count: loose.size })} label={t("loose.label")} closeLabel={t("pair.close")} onClose={onClose}>
      <p className={styles.warning}>{t(loose.size > 0 ? "loose.hint" : "loose.none")}</p>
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
    </Panel>
  );
}
