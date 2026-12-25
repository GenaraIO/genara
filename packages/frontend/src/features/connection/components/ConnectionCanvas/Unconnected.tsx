"use client";

import Link from "next/link";
import type { Scope } from "@/features/graph/model";
import type { ConnectionGraph } from "@/features/graph/useConnectionGraph";
import { useT } from "@/i18n";
import type { ProjectRef } from "@/utils/routes";
import CreateFlowButton from "./CreateFlowButton";
import styles from "./Unconnected.module.scss";

type Props = {
  projectId: string;
  projectRef: ProjectRef;
  title: string;
  accessHref: string;
  data: ConnectionGraph;
  /** What a flow created from here starts with. */
  open?: Scope;
};

/** Where no line is drawn yet: the ways to connect something, by a line, by its access or on a flow. */
export default function Unconnected({ projectId, projectRef, title, accessHref, data, open }: Props) {
  const t = useT("connection");
  return (
    <div className={styles.panel}>
      <span>
        <strong>{title}</strong>
        {t("map.emptyText")}
      </span>
      <div className={styles.actions}>
        {!open && <CreateFlowButton projectId={projectId} projectRef={projectRef} data={data} />}
        <Link href={accessHref} className="secondary-button medium-button">
          {t("map.emptyAction")}
        </Link>
      </div>
    </div>
  );
}
