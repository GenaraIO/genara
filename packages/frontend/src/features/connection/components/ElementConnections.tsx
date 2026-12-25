"use client";

import { useConnections } from "@/features/graph/hooks";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Textbox } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import type { ConnectionResponse } from "@core/schemas/connection";
import type { ElementTypeName } from "@core/schemas/flow";
import type { ProjectRef } from "@/utils/routes";
import ConnectionList from "./ConnectionList/ConnectionList";
import DeleteConnectionDialog from "./DeleteConnectionDialog";
import NewConnectionDialog from "./NewConnectionDialog";

type Props = {
  projectId: string;
  projectRef: ProjectRef;
  element: { type: ElementTypeName; id: string };
  /** The side a new connection puts this element on: a database or a tool is reached, a caller calls. */
  side: "from" | "to";
};

/** The access tab of one element: every connection to or from it, of every kind. */
export default function ElementConnections({ projectId, projectRef, element, side }: Props) {
  const t = useT("connection");
  const { data: connections = [], isLoading, isError } = useConnections(projectId, { of: element.id });
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ConnectionResponse | null>(null);
  const unflowed = connections.filter((connection) => connection.flows.length === 0).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ alignItems: "center", display: "flex", gap: 12, justifyContent: "space-between" }}>
        <Textbox.Helper>{t("element.summary", { count: connections.length, unflowed })}</Textbox.Helper>
        <button type="button" className="secondary-button small-button" onClick={() => setAdding(true)}>
          <Plus size={14} /> {t("new.open")}
        </button>
      </div>
      {isLoading && <Textbox.Helper>{t("loading")}</Textbox.Helper>}
      {isError && <Textbox.Error>{errorText("ERR_CLIENT_CONNECTIONS_LOAD_FAILED")}</Textbox.Error>}
      {!isLoading && !isError && (
        <ConnectionList connections={connections} projectRef={projectRef} emptyText={t("element.empty")} onRemove={setRemoving} />
      )}
      <Textbox.Helper>{t("element.hint")}</Textbox.Helper>
      {adding && <NewConnectionDialog projectId={projectId} fixed={{ side, ref: element }} onClose={() => setAdding(false)} />}
      {removing && <DeleteConnectionDialog projectId={projectId} connection={removing} onClose={() => setRemoving(null)} />}
    </div>
  );
}
