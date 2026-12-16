"use client";

import type { EndpointRow } from "../../model";
import { MethodBadge } from "../shared";
import type { ServiceActions } from "../shared";
import OverviewCard from "./OverviewCard";
import { useT } from "@/i18n";
import styles from "./OverviewTab.module.scss";
import shared from "../shared/shared.module.scss";

const PREVIEW = 6;

type Props = { endpoints: EndpointRow[]; actions: ServiceActions };

export default function EndpointsCard({ endpoints, actions }: Props) {
  const t = useT("serviceDetail");
  const showAll = () => actions.openModal("endpoints");

  return (
    <OverviewCard label={t("endpoints.title")}>
      <OverviewCard.Header title={t("endpoints.title")} count={endpoints.length}>
        <OverviewCard.ViewAll onClick={showAll} />
      </OverviewCard.Header>
      {endpoints.slice(0, PREVIEW).map((row) => (
        <button
          key={row.endpoint.id}
          type="button"
          className={styles.previewEndpoint}
          title={row.endpoint.path}
          onClick={() => actions.openEndpoint(row.endpoint)}>
          <MethodBadge method={row.endpoint.method} />
          <span className={styles.previewPath}>
            <span className={`${shared.pathText} ${styles.previewPathText}`}>{row.endpoint.path}</span>
            <span
              className={`${row.described ? shared.pathDescription : shared.pathDescriptionMissing} ${styles.previewPathNote}`}>
              {row.endpoint.description}
            </span>
          </span>
          <span className={styles.previewIo}>{row.io}</span>
          <span className={row.described ? styles.dot : styles.dotWarning} />
        </button>
      ))}
      {endpoints.length > PREVIEW && (
        <OverviewCard.ShowAll label={t("endpoints.showAll", { count: endpoints.length })} onClick={showAll} />
      )}
    </OverviewCard>
  );
}
