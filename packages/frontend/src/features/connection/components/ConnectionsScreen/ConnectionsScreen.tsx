"use client";

import { useMemo, useState } from "react";
import { Minus, Plus, TriangleAlert } from "lucide-react";
import { Select, Textbox } from "@/components/ui";
import { useFlows } from "@/features/flow/hooks";
import { errorText, useT } from "@/i18n";
import type { ConnectionResponse } from "@core/schemas/connection";
import type { ProjectRef } from "@/utils/routes";
import { useConnections } from "../../hooks";
import BulkAccessDialog from "../BulkAccessDialog";
import ConnectionList from "../ConnectionList/ConnectionList";
import DeleteConnectionDialog from "../DeleteConnectionDialog";
import NewConnectionDialog from "../NewConnectionDialog";
import styles from "./ConnectionsScreen.module.scss";

const ALL_FLOWS = "";

const matches = (connection: ConnectionResponse, needle: string) =>
  [connection.from, connection.to].some((end) =>
    [end.label, end.detail ?? "", end.id].some((text) => text.toLowerCase().includes(needle)),
  ) || connection.flows.some((flow) => flow.name.toLowerCase().includes(needle));

/** The whole graph as one list: every connection, the flows that draw it, the ones no flow draws marked. */
export default function ConnectionsScreen({ projectId, projectRef }: { projectId: string; projectRef: ProjectRef }) {
  const t = useT("connection");
  const tCommon = useT("common");
  const { data: flows = [] } = useFlows(projectId);
  const [flow, setFlow] = useState(ALL_FLOWS);
  const [onlyUnflowed, setOnlyUnflowed] = useState(false);
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<"new" | "grant" | "revoke" | null>(null);
  const [removing, setRemoving] = useState<ConnectionResponse | null>(null);
  const all = useConnections(projectId);
  const filtered = useConnections(projectId, { flow: flow || undefined, unflowed: onlyUnflowed }, Boolean(flow) || onlyUnflowed);
  const source = flow || onlyUnflowed ? filtered : all;
  const unflowed = (all.data ?? []).filter((connection) => connection.flows.length === 0).length;

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (source.data ?? []).filter((connection) => !needle || matches(connection, needle));
  }, [source.data, search]);

  return (
    <div className={styles.screen}>
      <div className={styles.toolbar}>
        <Textbox.SearchField
          className={styles.search}
          placeholder={t("screen.search")}
          aria-label={t("screen.search")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select.Input
          ariaLabel={t("screen.flow")}
          prefix={t("screen.flow")}
          className={styles.filter}
          value={flow}
          onValueChange={setFlow}
          options={[{ value: ALL_FLOWS, label: tCommon("filterAll") }, ...flows.map((entry) => ({ value: entry.id, label: entry.name }))]}
        />
        <label className={styles.toggle}>
          <input type="checkbox" checked={onlyUnflowed} onChange={(e) => setOnlyUnflowed(e.target.checked)} />
          {t("screen.onlyUnflowed")}
        </label>
        <div className={styles.actions}>
          <button type="button" className="secondary-button medium-button" onClick={() => setDialog("revoke")}>
            <Minus size={14} /> {t("bulk.revoke")}
          </button>
          <button type="button" className="secondary-button medium-button" onClick={() => setDialog("grant")}>
            <Plus size={14} /> {t("bulk.grant")}
          </button>
          <button type="button" className="cta-button medium-button" onClick={() => setDialog("new")}>
            <Plus size={14} /> {t("new.open")}
          </button>
        </div>
      </div>

      {unflowed > 0 && !onlyUnflowed ? (
        <div className={styles.warning} role="status">
          <TriangleAlert size={14} />
          {t("screen.unflowedWarning", { count: unflowed })}
        </div>
      ) : null}

      <span className={styles.summary}>{t("screen.summary", { shown: shown.length, total: all.data?.length ?? 0 })}</span>

      {source.isLoading && <Textbox.Helper>{t("loading")}</Textbox.Helper>}
      {source.isError && <Textbox.Error>{errorText("ERR_CLIENT_CONNECTIONS_LOAD_FAILED")}</Textbox.Error>}
      {!source.isLoading && !source.isError && (
        <ConnectionList
          connections={shown}
          projectRef={projectRef}
          emptyText={(all.data?.length ?? 0) === 0 ? t("screen.empty") : t("screen.noMatch")}
          onRemove={setRemoving}
        />
      )}

      {dialog === "new" && <NewConnectionDialog projectId={projectId} onClose={() => setDialog(null)} />}
      {(dialog === "grant" || dialog === "revoke") && <BulkAccessDialog projectId={projectId} mode={dialog} onClose={() => setDialog(null)} />}
      {removing && <DeleteConnectionDialog projectId={projectId} connection={removing} onClose={() => setRemoving(null)} />}
    </div>
  );
}
