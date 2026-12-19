"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Modal, Tabs } from "@/components/ui";
import { useCollections } from "@/features/collection";
import { usePlugins } from "@/features/plugin";
import { useServices } from "@/features/service";
import { useTables } from "@/features/table";
import { errorText, useT } from "@/i18n";
import type { ResourceKind } from "@core/schemas/resource";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { DELETE_HINT, kindInfo, kindOf } from "../../kinds";
import { findEngine } from "../../engines";
import { useResources } from "../../hooks";
import DeleteDatabaseDialog from "../DeleteDatabaseDialog/DeleteDatabaseDialog";
import CollectionReferences from "../CollectionReferences/CollectionReferences";
import CollectionWorkspace from "../CollectionWorkspace/CollectionWorkspace";
import KindMark from "../KindMark/KindMark";
import ResourceSettings from "../ResourceSettings/ResourceSettings";
import TableWorkspace from "../TableWorkspace/TableWorkspace";
import UsedBy from "../UsedBy/UsedBy";
import styles from "./ResourceDetail.module.scss";

type Props = { projectId: string; projectRef: ProjectRef; kind: ResourceKind; id: string };

const TABS = {
  relational: ["tables", "used-by", "settings"],
  collection: ["collections", "references", "used-by", "settings"],
  keyvalue: ["used-by", "settings"],
  vector: ["used-by", "settings"],
} as const;
type TabSet = keyof typeof TABS;
type Tab = (typeof TABS)[TabSet][number];

const tabOf = (set: TabSet, requested: string | null): Tab =>
  (TABS[set] as readonly string[]).includes(requested ?? "") ? (requested as Tab) : TABS[set][0];

const formatEngineLine = (engine: string | undefined, kind: string) => (engine ? `${engine} · ${kind}` : kind);

export default function ResourceDetail({ projectId, projectRef, kind, id }: Props) {
  const t = useT("database");
  const router = useRouter();
  const searchParams = useSearchParams();
  const resources = useResources(projectId, kind);
  const databases = useResources(projectId, "databases");
  const tables = useTables(projectId);
  const services = useServices(projectId);
  const plugins = usePlugins(projectId);
  const resource = resources.data?.find((entry) => entry.id === id);
  // Only a document database has collections; asking for them elsewhere is a request no backend has to answer.
  const collections = useCollections(resource && kindOf(resource) === "collection" ? projectId : undefined);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // The database opens over its list; closing it goes back to the list underneath.
  const close = () => router.push(ROUTES.projectDatabases(projectRef));

  if (resources.isError) return <MissingDatabase message={errorText("ERR_CLIENT_DATABASE_LOAD_FAILED")} onClose={close} />;
  if (!resource) return resources.isLoading ? null : <MissingDatabase message={errorText("ERR_DATABASE_NOT_FOUND")} onClose={close} />;

  const databaseKind = kindOf(resource);
  const tab = tabOf(databaseKind, searchParams.get("tab"));
  const tableCount = (tables.data ?? []).filter((table) => table.databaseId === resource.id).length;
  const collectionCount = (collections.data ?? []).filter((collection) => collection.databaseId === resource.id).length;
  const databaseList = databases.data ?? [];
  const serviceCount = resource.access.length;
  // replace, not push: Back should leave the page, not walk through its tabs.
  // Not router.replace: the address may already show the name while the route segment holds the id.
  const selectTab = (next: string) => window.history.replaceState(null, "", `?tab=${next}`);

  return (
    <>
      {confirmDelete && (
        <DeleteDatabaseDialog
          projectId={projectId}
          kind={kind}
          resource={resource}
          message={t(DELETE_HINT[databaseKind])}
          onClose={() => setConfirmDelete(false)}
          onDeleted={() => router.push(ROUTES.projectDatabases(projectRef))}
        />
      )}
      <Modal open onOpenChange={(open) => !open && close()}>
        <Modal.Content variant="entity" width="1240px" fullscreenBelow className={styles.modal} label={resource.name}>
          <Modal.Header>
            <div className={styles.heading}>
              <div className={styles.titleLine}>
                <KindMark kind={databaseKind} />
                <h2 className={styles.title} title={resource.name}>
                  {resource.name}
                </h2>
                <span className={styles.engine}>{formatEngineLine(findEngine(plugins.data ?? [], { id: resource.id, kind: databaseKind })?.name, kindInfo(databaseKind).name)}</span>
              </div>
              {resource.description && <p className={styles.lede}>{resource.description}</p>}
            </div>
            <Modal.Close />
          </Modal.Header>

          <Modal.Body className={styles.body}>
            <Tabs value={tab} onValueChange={selectTab}>
              <Tabs.List
                label={t("detail.database")}
                variant="underline"
                className={styles.tabs}>
                {databaseKind === "relational" && (
                  <Tabs.Tab value="tables">
                    {t("detail.tables")}
                    <Tabs.Count>{tableCount}</Tabs.Count>
                  </Tabs.Tab>
                )}
                {databaseKind === "collection" && (
                  <>
                    <Tabs.Tab value="collections">
                      {t("detail.collections")}
                      <Tabs.Count>{collectionCount}</Tabs.Count>
                    </Tabs.Tab>
                    <Tabs.Tab value="references">{t("detail.references")}</Tabs.Tab>
                  </>
                )}
                <Tabs.Tab value="used-by">
                  {t("detail.usedBy")}
                  <Tabs.Count>
                    {serviceCount === 0 ? "–" : t("detail.services", { count: serviceCount })}
                  </Tabs.Count>
                </Tabs.Tab>
                <Tabs.Tab value="settings">{t("detail.settings")}</Tabs.Tab>
              </Tabs.List>

              {databaseKind === "relational" && (
                <Tabs.Panel value="tables" className={styles.panel}>
                  <TableWorkspace
                    projectId={projectId}
                    projectRef={projectRef}
                    database={resource}
                    databases={databaseList.map((entry) => ({ id: entry.id, name: entry.name }))}
                  />
                </Tabs.Panel>
              )}
              {databaseKind === "collection" && (
                <>
                  <Tabs.Panel value="collections" className={styles.panel}>
                    <CollectionWorkspace projectId={projectId} projectRef={projectRef} database={resource} databases={databaseList} />
                  </Tabs.Panel>
                  <Tabs.Panel value="references" className={styles.panel}>
                    <CollectionReferences projectId={projectId} database={resource} databases={databaseList} />
                  </Tabs.Panel>
                </>
              )}
              <Tabs.Panel value="used-by" className={styles.panel}>
                <UsedBy
                  projectId={projectId}
                  projectRef={projectRef}
                  kind={kind}
                  resource={resource}
                  services={(services.data ?? []).map((service) => ({ id: service.id, name: service.name }))}
                />
              </Tabs.Panel>
              <Tabs.Panel value="settings" className={styles.panel}>
                <ResourceSettings projectId={projectId} kind={kind} resource={resource} onDelete={() => setConfirmDelete(true)} />
              </Tabs.Panel>
            </Tabs>
          </Modal.Body>
        </Modal.Content>
      </Modal>
    </>
  );
}

function MissingDatabase({ message, onClose }: { message: string; onClose: () => void }) {
  const t = useT("database");
  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content variant="entity" label={t("list.databases")}>
        <Modal.Header>
          <Modal.Heading>{t("list.databases")}</Modal.Heading>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body>
          <p className={styles.error}>{message}</p>
        </Modal.Body>
      </Modal.Content>
    </Modal>
  );
}
