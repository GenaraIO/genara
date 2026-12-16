"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowUpRight, GitBranch } from "lucide-react";
import styles from "./EndpointLineagePanel.module.scss";
import { useProjectAddress } from "@/features/project";
import { useT } from "@/i18n";
import { ROUTES } from "@/utils/routes";
import { useEndpointLineage } from "../../hooks";

interface EndpointLineagePanelProps {
  projectId: string;
  serviceId: string;
  endpointId: string;
}

export default function EndpointLineagePanel({
  projectId,
  serviceId,
  endpointId,
}: EndpointLineagePanelProps) {
  const t = useT("endpoint");
  const { projectSlug } = useParams<{ projectSlug: string }>();
  const { ref } = useProjectAddress(projectSlug);
  const { data: workflows = [], isLoading } = useEndpointLineage(
    projectId,
    serviceId,
    endpointId,
  );

  if (isLoading || workflows.length === 0) return null;

  return (
    <section className={styles.panel} aria-labelledby="endpoint-lineage-heading">
      <span id="endpoint-lineage-heading" className={styles.heading}>
        {t("lineage")}
      </span>
      <ul className={styles.list}>
        {workflows.map((workflow) => (
          <li key={workflow.id}>
            <Link className={styles.item} href={ROUTES.projectWorkflow(ref, workflow.id)}>
              <GitBranch size={14} className={styles.icon} aria-hidden />
              <span className={styles.name}>{workflow.name}</span>
              <ArrowUpRight size={14} className={styles.arrow} aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
