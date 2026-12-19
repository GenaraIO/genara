"use client";

import { useCallback, useState } from "react";
import { ConfirmDialog, LoadingScreen } from "@/components/ui";
import { toast } from "@/store/toastStore";
import { errorText, useT } from "@/i18n";
import type { ProjectRef } from "@/utils/routes";
import type { EnumResponse } from "@core/schemas/enum";
import { useEnumDatabase, useEnumUses, useEnums } from "../../hooks";
import DeleteEnumDialog from "../DeleteEnumDialog/DeleteEnumDialog";
import { findEnumCandidates } from "../../database";
import DatabaseImportDialog from "../DatabaseImportDialog/DatabaseImportDialog";
import EnumEditor from "../EnumEditor/EnumEditor";
import EnumEmpty from "../EnumEmpty/EnumEmpty";
import EnumTable from "../EnumTable/EnumTable";
import NewEnumDialog from "../NewEnumDialog/NewEnumDialog";
import StandardListDialog from "../StandardListDialog/StandardListDialog";
import styles from "./EnumsTab.module.scss";

interface EnumsTabProps {
  projectId: string;
  projectRef: ProjectRef;
  /** The enum open in the editor modal, from the URL; null closes it. */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** The page header owns the create button; the tab opens the dialog while this is set. */
  creating: boolean;
  onCreatingChange: (creating: boolean) => void;
}

export default function EnumsTab({
  projectId,
  projectRef,
  selectedId,
  onSelect,
  creating,
  onCreatingChange,
}: EnumsTabProps) {
  const t = useT("enum");
  const { data: enums = [], isLoading, isError } = useEnums(projectId);
  const uses = useEnumUses(
    projectId,
    enums.map((definition) => definition.id),
  );
  const { tables } = useEnumDatabase(projectId);
  const candidates = findEnumCandidates(tables, enums);
  const [browsing, setBrowsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState<EnumResponse | null>(null);
  const [newId, setNewId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<string | null | undefined>(undefined);

  const onDirtyChange = useCallback((next: boolean) => setDirty(next), []);
  const selected = enums.find((definition) => definition.id === selectedId);

  // Leaving an enum with unsaved edits asks first; the edits would be gone otherwise.
  const select = (id: string | null) => {
    if (dirty && id !== selectedId) return setPending(id);
    onSelect(id);
  };

  const created = (saved: EnumResponse) => {
    onCreatingChange(false);
    setBrowsing(false);
    setNewId(saved.id);
    toast.success(t("toast.created", { name: saved.name }), {
      detail: t("toast.createdDetail", { count: saved.members.length }),
      action: { label: t("toast.open"), onClick: () => onSelect(saved.id) },
    });
  };

  const imported = (saved: EnumResponse[]) => {
    setImporting(false);
    setNewId(saved[saved.length - 1]!.id);
    toast.success(t("import.done", { count: saved.length }), { detail: t("import.doneDetail") });
  };

  const dialogs = (
    <>
      {creating && (
        <NewEnumDialog
          projectId={projectId}
          onClose={() => onCreatingChange(false)}
          onCreated={created}
          canImport={candidates.length > 0}
          onStandard={() => {
            onCreatingChange(false);
            setBrowsing(true);
          }}
          onImport={() => {
            onCreatingChange(false);
            setImporting(true);
          }}
        />
      )}
      {browsing && (
        <StandardListDialog
          projectId={projectId}
          takenNames={enums.map((definition) => definition.name)}
          onClose={() => setBrowsing(false)}
          onCreated={created}
        />
      )}
      {importing && (
        <DatabaseImportDialog
          projectId={projectId}
          candidates={candidates}
          takenNames={enums.map((definition) => definition.name)}
          onClose={() => setImporting(false)}
          onImported={imported}
        />
      )}
      {deleting && (
        <DeleteEnumDialog
          projectId={projectId}
          definition={deleting}
          uses={uses.get(deleting.id) ?? []}
          onClose={() => setDeleting(null)}
        />
      )}
      {pending !== undefined && (
        <ConfirmDialog
          title={t("discard.title")}
          message={t("discard.message")}
          confirmLabel={t("discard.confirm")}
          onCancel={() => setPending(undefined)}
          onConfirm={() => {
            setDirty(false);
            onSelect(pending);
            setPending(undefined);
          }}
        />
      )}
    </>
  );

  if (isLoading) return <LoadingScreen />;
  if (isError)
    return <p className={styles.errorText}>{errorText("ERR_CLIENT_ENUM_LOAD_FAILED")}</p>;

  return (
    <>
      {dialogs}
      {enums.length === 0 ? (
        <EnumEmpty
          candidates={candidates}
          onImport={() => setImporting(true)}
          onCreate={() => onCreatingChange(true)}
          onStandard={() => setBrowsing(true)}
        />
      ) : (
        <EnumTable enums={enums} uses={uses} newId={newId} onOpen={select} onDelete={setDeleting} />
      )}
      {selected && (
        <EnumEditor
          key={selected.id}
          projectId={projectId}
          projectRef={projectRef}
          definition={selected}
          enums={enums}
          uses={uses}
          onSelect={select}
          onCreate={() => onCreatingChange(true)}
          onDirtyChange={onDirtyChange}
          onDeleted={() => {
            setDirty(false);
            onSelect(null);
          }}
        />
      )}
    </>
  );
}
