"use client";

import { useEffect, useState } from "react";
import { Tabs } from "@/components/ui";
import { DataTypeModal } from "@/features/data-type";
import { EndpointModal, type EndpointResponse } from "@/features/endpoint";
import { EventModal, type EventResponse } from "@/features/event";
import { FunctionModal, type FunctionResponse } from "@/features/function";
import { errorText, useT } from "@/i18n";
import { ROUTES, useAppRouter, type ProjectRef } from "@/utils/routes";
import { useServiceView } from "../../useServiceView";
import EndpointsTab from "../EndpointsTab/EndpointsTab";
import EventsTab from "../EventsTab/EventsTab";
import ModelTab from "../ModelTab/ModelTab";
import OverviewTab from "../OverviewTab/OverviewTab";
import PluginsTab from "../PluginsTab/PluginsTab";
import FunctionsTab from "../FunctionsTab/FunctionsTab";
import ServiceHeader from "../ServiceHeader/ServiceHeader";
import SettingsTab from "../SettingsTab/SettingsTab";
import TypesTab from "../TypesTab/TypesTab";
import VariablesTab from "../VariablesTab/VariablesTab";
import ViewAllModal from "../ViewAllModal/ViewAllModal";
import type { ServiceActions, ServiceTab, ViewAllKind } from "../shared";
import styles from "./ServiceDetail.module.scss";

type Props = { projectId: string; projectRef: ProjectRef; serviceId: string };

const SHORTCUTS: Record<string, "endpoint" | "type" | "event"> = { e: "endpoint", t: "type", v: "event" };

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

export default function ServiceDetail({ projectId, projectRef, serviceId }: Props) {
  const t = useT("serviceDetail");
  const router = useAppRouter();
  const { view, error } = useServiceView(projectId, serviceId);
  const [tab, setTab] = useState<ServiceTab>("overview");
  const [modal, setModal] = useState<ViewAllKind | null>(null);
  const [endpoint, setEndpoint] = useState<EndpointResponse | "new" | null>(null);
  const [event, setEvent] = useState<EventResponse | "new" | null>(null);
  const [creatingType, setCreatingType] = useState(false);
  const [functionModal, setFunctionModal] = useState<FunctionResponse | "new" | null>(null);

  useEffect(() => {
    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.metaKey || keyEvent.ctrlKey || keyEvent.altKey || isTyping(keyEvent.target)) return;
      if (document.querySelector("dialog[open]")) return;
      const action = SHORTCUTS[keyEvent.key.toLowerCase()];
      if (!action) return;
      keyEvent.preventDefault();
      if (action === "endpoint") setEndpoint("new");
      if (action === "type") setCreatingType(true);
      if (action === "event") setEvent("new");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (error) {
    return (
      <div className={styles.page}>
        <p className={styles.errorText}>{errorText("ERR_CLIENT_SERVICE_LOAD_FAILED")}</p>
      </div>
    );
  }

  if (!view) return null;

  const actions: ServiceActions = {
    goTab: (next) => {
      setModal(null);
      setTab(next);
    },
    openModal: setModal,
    newEndpoint: () => setEndpoint("new"),
    openEndpoint: setEndpoint,
    newType: () => setCreatingType(true),
    openType: (id) => router.toProjectDataTypeDetail(projectRef, id),
    newEvent: () => setEvent("new"),
    openEvent: setEvent,
    newFunction: () => setFunctionModal("new"),
    openFunction: setFunctionModal,
    openService: (id) => router.toProjectService(projectRef, id),
    openFlow: (id) => router.toProjectFlow(projectRef, id),
    openDatabase: (id) => router.push(ROUTES.projectDatabase(projectRef, id)),
  };

  const counts: Record<ServiceTab, number | null> = {
    overview: null,
    endpoints: view.endpoints.length,
    types: view.types.length,
    model: null,
    events: view.events.length,
    functions: view.functions.length,
    vars: view.variables.length,
    plugins: view.plugins.filter((plugin) => plugin.on).length,
    settings: null,
  };
  const tabs: ServiceTab[] = ["overview", "endpoints", "types", "model", "events", "functions", "vars", "plugins", "settings"];

  return (
    <div className={styles.page}>
      {endpoint && (
        <EndpointModal
          projectId={projectId}
          initialServiceId={serviceId}
          endpoint={endpoint === "new" ? undefined : endpoint}
          onClose={() => setEndpoint(null)}
        />
      )}
      {creatingType && <DataTypeModal projectId={projectId} onClose={() => setCreatingType(false)} />}
      {event && (
        <EventModal
          projectId={projectId}
          event={event === "new" ? undefined : event}
          onClose={() => setEvent(null)}
        />
      )}
      {functionModal && (
        <FunctionModal
          projectId={projectId}
          serviceId={serviceId}
          fn={functionModal === "new" ? undefined : functionModal}
          onClose={() => setFunctionModal(null)}
        />
      )}
      {modal && (
        <ViewAllModal kind={modal} view={view} actions={actions} onClose={() => setModal(null)} />
      )}

      <ServiceHeader view={view} projectId={projectId} projectRef={projectRef} actions={actions} />

      <Tabs.Root value={tab} onValueChange={(next) => setTab(next as ServiceTab)} className={styles.tabs}>
        <Tabs.List label={t("tabs.label")} variant="underline" className={styles.tabList}>
          {tabs.map((id) => (
            <Tabs.Tab key={id} value={id} className={styles.tab}>
              <span className={styles.tabLabel} data-label={t(`tabs.${id}`)}>
                {t(`tabs.${id}`)}
              </span>
              {counts[id] !== null && (
                <Tabs.Count className={counts[id] === 0 ? styles.tabCountZero : styles.tabCount}>
                  {counts[id]}
                </Tabs.Count>
              )}
            </Tabs.Tab>
          ))}
        </Tabs.List>

        <Tabs.Panel value="overview" className={styles.panel}>
          <OverviewTab view={view} projectRef={projectRef} actions={actions} />
        </Tabs.Panel>
        <Tabs.Panel value="endpoints" className={styles.panel}>
          <EndpointsTab view={view} projectRef={projectRef} actions={actions} />
        </Tabs.Panel>
        <Tabs.Panel value="types" className={styles.panel}>
          <TypesTab view={view} projectRef={projectRef} actions={actions} />
        </Tabs.Panel>
        <Tabs.Panel value="model" className={styles.panel}>
          <ModelTab view={view} projectId={projectId} projectRef={projectRef} />
        </Tabs.Panel>
        <Tabs.Panel value="events" className={styles.panel}>
          <EventsTab view={view} projectRef={projectRef} actions={actions} />
        </Tabs.Panel>
        <Tabs.Panel value="functions" className={styles.panel}>
          <FunctionsTab view={view} projectRef={projectRef} actions={actions} />
        </Tabs.Panel>
        <Tabs.Panel value="vars" className={styles.panel}>
          <VariablesTab view={view} projectRef={projectRef} />
        </Tabs.Panel>
        <Tabs.Panel value="plugins" className={styles.panel}>
          <PluginsTab view={view} projectId={projectId} projectRef={projectRef} />
        </Tabs.Panel>
        <Tabs.Panel value="settings" className={styles.panel}>
          <SettingsTab view={view} projectId={projectId} projectRef={projectRef} />
        </Tabs.Panel>
      </Tabs.Root>
    </div>
  );
}
