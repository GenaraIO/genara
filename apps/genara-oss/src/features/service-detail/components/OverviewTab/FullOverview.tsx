"use client";

import type { ProjectRef } from "@/utils/routes";
import type { ServiceView } from "../../useServiceView";
import type { ServiceActions } from "../shared";
import AttentionCard, { ATTENTION_PREVIEW } from "./AttentionCard";
import ConnectionsCard, { DATABASES_PREVIEW, USED_BY_PREVIEW, USES_PREVIEW } from "./ConnectionsCard";
import EndpointsCard from "./EndpointsCard";
import EventsCard from "./EventsCard";
import RecentChangesCard from "./RecentChangesCard";
import TypesCard from "./TypesCard";
import styles from "./OverviewTab.module.scss";

type Props = { view: ServiceView; projectRef: ProjectRef; actions: ServiceActions };

// The side column keeps its height: when the cards above it grow, recent changes shrink to two.
const isCrowded = ({ uses, usedBy, databases, attention }: ServiceView) =>
  uses.length > USES_PREVIEW ||
  usedBy.length > USED_BY_PREVIEW ||
  databases.length > DATABASES_PREVIEW ||
  attention.length > ATTENTION_PREVIEW;

export default function FullOverview({ view, projectRef, actions }: Props) {
  return (
    <div className={styles.overview}>
      <div className={styles.overviewColumn}>
        <EndpointsCard endpoints={view.endpoints} actions={actions} />
        <div className={styles.overviewPair}>
          <TypesCard types={view.types} actions={actions} />
          <EventsCard events={view.events} actions={actions} />
        </div>
      </div>
      <div className={styles.overviewColumn}>
        <ConnectionsCard uses={view.uses} usedBy={view.usedBy} databases={view.databases} actions={actions} />
        <AttentionCard attention={view.attention} projectRef={projectRef} actions={actions} />
        <RecentChangesCard view={view} projectRef={projectRef} limit={isCrowded(view) ? 2 : 3} />
      </div>
    </div>
  );
}
