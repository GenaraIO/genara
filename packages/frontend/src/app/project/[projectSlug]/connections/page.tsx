"use client";

import { useState } from "react";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { ActorsTab, useActors, type ActorResponse } from "@/features/actor";
import { ConnectionsScreen, useConnections } from "@/features/connection";
import { useProjectAddress, useProjectId } from "@/features/project";
import { PageHeader } from "@/components/layout";
import { Tabs } from "@/components/ui";
import { useT } from "@/i18n";
import styles from "./page.module.scss";

const CONNECTIONS_TAB = "connections";
const ACTORS_TAB = "actors";

// The tab lives in the URL, so a link can open the actors directly.
function useConnectionsTab() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = searchParams.get("tab") === ACTORS_TAB ? ACTORS_TAB : CONNECTIONS_TAB;
  const navigate = (next: string) => router.replace(next === ACTORS_TAB ? `${pathname}?tab=${ACTORS_TAB}` : pathname, { scroll: false });
  return { tab, navigate };
}

/** All access of the project: the connections between its elements, and the actors that call from outside. */
export default function ConnectionsPage() {
  const t = useT("connection");
  const { projectSlug } = useParams<{ projectSlug: string }>();
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  const { tab, navigate } = useConnectionsTab();
  const { data: connections = [] } = useConnections(projectId);
  const { data: actors = [] } = useActors(projectId);
  const [editingActor, setEditingActor] = useState<ActorResponse | "new" | null>(null);

  return (
    <div className={styles.container}>
      <PageHeader
        title={t("page.title")}
        subtitle={t("page.subtitle")}
        actions={
          tab === ACTORS_TAB ? (
            <button className="cta-button medium-button" onClick={() => setEditingActor("new")}>
              <Plus size={16} /> {t("actors.new")}
            </button>
          ) : undefined
        }
      />
      <Tabs value={tab} onValueChange={navigate}>
        <Tabs.List label={t("page.tabs")} variant="underline" className={styles.tabs}>
          <Tabs.Tab value={CONNECTIONS_TAB}>
            {t("page.connections")}
            <Tabs.Count>{connections.length}</Tabs.Count>
          </Tabs.Tab>
          <Tabs.Tab value={ACTORS_TAB}>
            {t("page.actors")}
            <Tabs.Count>{actors.length}</Tabs.Count>
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value={CONNECTIONS_TAB} className={styles.panel}>
          <ConnectionsScreen projectId={projectId} projectRef={ref} />
        </Tabs.Panel>
        <Tabs.Panel value={ACTORS_TAB} className={styles.panel}>
          <ActorsTab projectId={projectId} projectRef={ref} editing={editingActor} onEditingChange={setEditingActor} />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
