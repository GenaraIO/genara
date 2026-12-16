"use client";

import { useT } from "@/i18n";
import { typeSource, type TypeRow } from "../../model";
import type { ServiceActions } from "../shared";
import OverviewCard from "./OverviewCard";
import styles from "./OverviewTab.module.scss";
import shared from "../shared/shared.module.scss";

const PREVIEW = 5;

type Props = { types: TypeRow[]; actions: ServiceActions };

export default function TypesCard({ types, actions }: Props) {
  const t = useT("serviceDetail");
  const onlyHere = types.filter((row) => row.sharedWith === 0).length;
  const showAll = () => actions.openModal("types");

  return (
    <OverviewCard label={t("types.title")}>
      <OverviewCard.Header
        title={t("types.title")}
        count={t("types.count", { only: onlyHere, shared: types.length - onlyHere })}>
        <OverviewCard.ViewAll onClick={showAll} />
      </OverviewCard.Header>
      {types.length === 0 && <p className={shared.quiet}>{t("types.none")}</p>}
      {types.slice(0, PREVIEW).map((row) => (
        <button
          key={row.dataType.id}
          type="button"
          className={styles.previewRow}
          title={row.dataType.name}
          onClick={() => actions.openType(row.dataType.id)}>
          <span className={`${row.sharedWith === 0 ? shared.monoName : shared.monoNameMuted} ${styles.previewName}`}>
            {row.dataType.name}
          </span>
          <span className={styles.previewSide}>
            {row.sharedWith === 0 ? t("types.fields", { count: row.fieldCount }) : typeSource(row)}
          </span>
        </button>
      ))}
      {types.length > PREVIEW && <OverviewCard.ShowAll label={t("types.showAll", { count: types.length })} onClick={showAll} />}
    </OverviewCard>
  );
}
