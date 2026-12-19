"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Lock } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { Tabs } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import type { AccessMatrixActor } from "@core/schemas/access-control";
import { usePinnedManifests, usePlugins } from "@/features/plugin";
import { useAccessControlMutations, useAccessMatrix, type SetAccess } from "../../hooks";
import {
  actorKey,
  findOrphanedEntries,
  findUnenforcedServices,
  findWorldShadowedEndpoints,
  indexEntries,
  isClosedEntry,
  mergeDraftRoles,
  orderCallers,
  serviceGroups,
} from "../../model";
import AccessMatrix from "../AccessMatrix/AccessMatrix";
import CallerList from "../CallerList/CallerList";
import CallerPanel from "../CallerPanel/CallerPanel";
import ReceiverList from "../ReceiverList/ReceiverList";
import ReceiverPanel from "../ReceiverPanel/ReceiverPanel";
import styles from "./AccessScreen.module.scss";

type View = "caller" | "receiver" | "matrix";

const isView = (value: string): value is View => value === "caller" || value === "receiver" || value === "matrix";

function Header({ actions }: { actions?: ReactNode }) {
  const t = useT("access");
  return (
    <PageHeader
      title={t("title")}
      subtitle={t("subtitle")}
      actions={actions}
    />
  );
}

function EmptyAccess() {
  const t = useT("access");
  return (
    <div className={styles.empty}>
      <span className={styles.emptyIcon}>
        <Lock size={20} strokeWidth={1.6} />
      </span>
      <h2 className={styles.emptyTitle}>{t("empty.title")}</h2>
      <p className={styles.emptyText}>{t("empty.text")}</p>
      <span className={styles.emptyExample}>{t("empty.example")}</span>
    </div>
  );
}

export default function AccessScreen({ projectId }: { projectId: string }) {
  const t = useT("access");
  const { data, isLoading, isError } = useAccessMatrix(projectId);
  const { setAccess } = useAccessControlMutations(projectId);
  const plugins = usePlugins(projectId);
  const pinned = usePinnedManifests(plugins.data);
  const [view, setView] = useState<View>("caller");
  const [callerKey, setCallerKey] = useState<string | null>(null);
  const [receiverId, setReceiverId] = useState<string | null>(null);
  const [draftRoles, setDraftRoles] = useState<string[]>([]);

  const allowed = useMemo(() => indexEntries(data?.entries ?? []), [data]);
  const callers = useMemo(() => orderCallers(mergeDraftRoles(data?.actors ?? [], draftRoles)), [data, draftRoles]);
  const receivers = useMemo(() => serviceGroups(data ?? { endpoints: [], actors: [], entries: [] }), [data]);
  const receiver = receivers.find((group) => group.serviceId === receiverId) ?? receivers[0];
  const caller =
    callers.find((actor) => actorKey(actor) === callerKey) ??
    callers.find((actor) => actor.type === "SERVICE") ??
    callers[0];

  if (isLoading) {
    return (
      <>
        <Header />
        <p className={styles.stateText}>{t("loading")}</p>
      </>
    );
  }
  if (isError) {
    return (
      <>
        <Header />
        <p className={styles.errorText}>{errorText("ERR_CLIENT_ACCESS_MATRIX_LOAD_FAILED")}</p>
      </>
    );
  }
  if (!data || data.endpoints.length === 0 || caller === undefined || receiver === undefined) {
    return (
      <>
        <Header />
        <EmptyAccess />
      </>
    );
  }

  const onSet: SetAccess = (endpointIds, actor, value) =>
    setAccess.mutate({ endpointIds, actorType: actor.type, actorRef: actor.ref, allowed: value });
  const openCaller = (actor: AccessMatrixActor) => {
    setCallerKey(actorKey(actor));
    setView("caller");
  };
  const addRole = (role: string) => {
    setDraftRoles((roles) => (roles.includes(role) ? roles : [...roles, role]));
    setCallerKey(actorKey({ type: "ROLE", ref: role }));
  };
  // A service is both a caller and a receiver, so the view change keeps the same service selected.
  const changeView = (next: View) => {
    if (next === "receiver" && receivers.some((group) => group.serviceId === caller.ref && caller.type === "SERVICE")) {
      setReceiverId(caller.ref);
    }
    if (next === "caller" && callers.some((actor) => actor.type === "SERVICE" && actor.ref === receiver.serviceId)) {
      setCallerKey(actorKey({ type: "SERVICE", ref: receiver.serviceId }));
    }
    setView(next);
  };
  const serviceCount = data.actors.filter((actor) => actor.type === "SERVICE").length;
  // Only once the plugins and their installed versions are known: an unanswered request must not claim nothing enforces the rules.
  const unenforced = plugins.data === undefined || pinned === undefined ? [] : findUnenforcedServices(data, plugins.data, pinned);
  const closedCount = data.entries.filter(isClosedEntry).length;
  const shadowed = findWorldShadowedEndpoints(data);
  const orphaned = findOrphanedEntries(data);
  const endpointById = new Map(data.endpoints.map((endpoint) => [endpoint.id, endpoint]));
  // The workflow that draws an orphaned arrow is where the user removes or redraws it.
  const formatOrphan = (entry: (typeof orphaned)[number]) => {
    const endpoint = endpointById.get(entry.endpointId);
    const route = endpoint ? `${endpoint.method} ${endpoint.path}` : entry.endpointId;
    const workflows = (entry.workflows ?? []).map((workflow) => workflow.name).join(", ");
    return workflows ? t("hint.orphanedEntry", { route, workflows }) : route;
  };

  return (
    <Tabs.Root value={view} onValueChange={(value) => isView(value) && changeView(value)}>
      <Header
        actions={
          <>
            <span className={styles.scale}>
              {t("scale.services", { count: serviceCount })} · {t("scale.endpoints", { count: data.endpoints.length })}
            </span>
            <Tabs.List label={t("view")}>
              <Tabs.Tab value="caller">{t("byCaller")}</Tabs.Tab>
              <Tabs.Tab value="receiver">{t("byReceiver")}</Tabs.Tab>
              <Tabs.Tab value="matrix">{t("matrix")}</Tabs.Tab>
            </Tabs.List>
          </>
        }
      />

      {unenforced.length > 0 && (
        <p className={styles.hint} role="status">
          {t("hint.unenforced", { services: unenforced.join(", ") })}
        </p>
      )}
      {closedCount > 0 && (
        <p className={styles.hint} role="status">
          {t("hint.closed", { count: closedCount })}
        </p>
      )}
      {shadowed.length > 0 && (
        <p className={styles.hint} role="status">
          {t("hint.worldShadows", {
            count: shadowed.length,
            endpoints: shadowed.map((endpoint) => `${endpoint.method} ${endpoint.path}`).join(", "),
          })}
        </p>
      )}
      {orphaned.length > 0 && (
        <p className={styles.hint} role="status">
          {t("hint.orphaned", { count: orphaned.length, entries: orphaned.map(formatOrphan).join("; ") })}
        </p>
      )}

      <Tabs.Panel value="caller">
        <div className={styles.callerView}>
          <CallerList
            data={data}
            allowed={allowed}
            callers={callers}
            selected={caller}
            onSelect={(actor) => setCallerKey(actorKey(actor))}
            onAddRole={addRole}
          />
          <CallerPanel key={actorKey(caller)} data={data} allowed={allowed} caller={caller} onSet={onSet} />
        </div>
      </Tabs.Panel>

      <Tabs.Panel value="receiver">
        <div className={styles.callerView}>
          <ReceiverList receivers={receivers} selectedId={receiver.serviceId} onSelect={setReceiverId} />
          <ReceiverPanel
            key={receiver.serviceId}
            serviceName={receiver.serviceName}
            endpoints={receiver.endpoints}
            callers={callers}
            allowed={allowed}
            onSet={onSet}
          />
        </div>
      </Tabs.Panel>

      <Tabs.Panel value="matrix">
        <AccessMatrix data={data} allowed={allowed} callers={callers} onSet={onSet} onOpenCaller={openCaller} />
      </Tabs.Panel>
    </Tabs.Root>
  );
}
