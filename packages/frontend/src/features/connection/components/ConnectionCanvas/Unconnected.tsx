"use client";

import { useState } from "react";
import Link from "next/link";
import FlowModal from "@/features/flow/components/FlowModal/FlowModal";
import type { ElementRef } from "@/features/flow/doc";
import { useT } from "@/i18n";
import { useAppRouter } from "@/utils/router";
import type { ProjectRef } from "@/utils/routes";
import styles from "./Unconnected.module.scss";

type Props = {
  projectId: string;
  projectRef: ProjectRef;
  title: string;
  accessHref: string;
  /** What a flow created from here starts with. */
  shows?: ElementRef;
};

/** Where no line is drawn yet: the two ways to connect something, by its access or on a flow. */
export default function Unconnected({ projectId, projectRef, title, accessHref, shows }: Props) {
  const t = useT("connection");
  const router = useAppRouter();
  const [creating, setCreating] = useState(false);
  return (
    <>
      <div className={styles.panel}>
        <span>
          <strong>{title}</strong>
          {t("map.emptyText")}
        </span>
        <div className={styles.actions}>
          <button type="button" className="secondary-button medium-button" onClick={() => setCreating(true)}>
            {t("map.emptyFlow")}
          </button>
          <Link href={accessHref} className="cta-button medium-button">
            {t("map.emptyAction")}
          </Link>
        </div>
      </div>
      {creating && <FlowModal projectId={projectId} shows={shows} onClose={() => setCreating(false)} onSaved={(flow) => router.toProjectFlow(projectRef, flow.name)} />}
    </>
  );
}
