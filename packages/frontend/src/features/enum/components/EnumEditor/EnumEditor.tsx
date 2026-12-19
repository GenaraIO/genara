"use client";

import { useEffect, useState } from "react";
import { ClipboardPaste, Eye, Trash2, X } from "lucide-react";
import { Tabs, Textbox, useModalDialog } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import type { ProjectRef } from "@/utils/routes";
import type { EnumResponse } from "@core/schemas/enum";
import { useEnumDatabase, useEnumMutations } from "../../hooks";
import DeleteEnumDialog from "../DeleteEnumDialog/DeleteEnumDialog";
import {
  buildEnumBody,
  buildEnumDraft,
  buildMemberKey,
  collectEnumDraftIssues,
  type EnumDraft,
  type EnumUse,
} from "../../model";
import type { PastedMember } from "../../paste";
import EnumPreview from "../EnumPreview/EnumPreview";
import KindSelect from "../KindSelect/KindSelect";
import PasteValuesDialog from "../PasteValuesDialog/PasteValuesDialog";
import EnumSideList from "./EnumSideList";
import DatabaseSyncPanel from "./DatabaseSyncPanel";
import UsedByPanel from "./UsedByPanel";
import ValueRows from "./ValueRows";
import styles from "./EnumEditor.module.scss";

type Props = {
  projectId: string;
  projectRef: ProjectRef;
  definition: EnumResponse;
  enums: EnumResponse[];
  uses: Map<string, EnumUse[]>;
  onSelect: (id: string | null) => void;
  onCreate: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onDeleted: () => void;
};

type PanelTab = "usedBy" | "database" | "preview";

// What the user can change, without the row keys that only exist for React.
const describeDraft = (draft: EnumDraft) =>
  JSON.stringify([
    draft.name,
    draft.description,
    draft.kind,
    draft.members.map((member) => [member.value, member.name, member.description]),
  ]);

/** One enum in a modal laid out like the data type editor: values in the middle, uses, database and code preview on the right. */
export default function EnumEditor({
  projectId,
  projectRef,
  definition,
  enums,
  uses,
  onSelect,
  onCreate,
  onDirtyChange,
  onDeleted,
}: Props) {
  const t = useT("enum");
  const tCommon = useT("common");
  const { update } = useEnumMutations(projectId);
  const { settle } = useEnumDatabase(projectId);
  const [baseline, setBaseline] = useState(() => buildEnumDraft(definition));
  const [draft, setDraft] = useState(baseline);
  const [tried, setTried] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [panel, setPanel] = useState<PanelTab>("usedBy");

  const enumUses = uses.get(definition.id) ?? [];
  const dirty = describeDraft(draft) !== describeDraft(baseline);
  const issues = collectEnumDraftIssues(draft);

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const append = (members: PastedMember[]) =>
    setDraft((current) => ({
      ...current,
      members: [
        ...current.members,
        ...members.map((member) => ({ key: buildMemberKey(), ...member, description: "" })),
      ],
    }));

  const save = async () => {
    setTried(true);
    if (issues.length > 0) return;
    const body = buildEnumBody(draft);
    try {
      // Columns first: the server refuses an enum that would strand a value a column still allows.
      await settle(definition.id, body);
      const saved = await update.mutateAsync({ id: definition.id, data: body });
      const next = buildEnumDraft(saved);
      setBaseline(next);
      setDraft(next);
      setTried(false);
      toast.success(t("toast.saved", { name: saved.name }));
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_ENUM_SAVE_FAILED"));
    }
  };

  const {
    ref: dialogRef,
    onCancel: onDialogCancel,
    ...backdropDismiss
  } = useModalDialog(() => onSelect(null));

  const shown = issues.length === 0 ? buildEnumBody(draft) : definition;

  return (
    <dialog
      className={styles.backdrop}
      ref={dialogRef}
      onCancel={onDialogCancel}
      {...(dirty ? {} : backdropDismiss)}
      aria-label={definition.name}>
      <div className={styles.modal} onClick={(event) => event.stopPropagation()}>
        {pasting && (
          <PasteValuesDialog
            kind={draft.kind}
            taken={draft.members.map((member) => member.value.trim())}
            onClose={() => setPasting(false)}
            onAdd={(members) => {
              append(members);
              setPasting(false);
            }}
          />
        )}
        {deleting && (
          <DeleteEnumDialog
            projectId={projectId}
            definition={definition}
            uses={enumUses}
            onClose={() => setDeleting(false)}
            onDeleted={() => {
              onDirtyChange(false);
              onDeleted();
            }}
          />
        )}

        <header className={styles.topBar}>
          <h2 className={styles.title} title={definition.name}>
            {definition.name}
          </h2>
          <span className={styles.tag}>{t(`kind.${definition.kind}`)}</span>
          <span className={styles.spacer} />
          <button
            type="button"
            className={styles.iconButton}
            onClick={() => onSelect(null)}
            aria-label={t("editor.close")}>
            <X size={18} aria-hidden />
          </button>
        </header>

        <div className={styles.basics}>
          <Textbox.Root label={t("editor.name")} className={styles.nameField}>
            <Textbox.InputWrapper className="input-secondary">
              <Textbox.Input
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </Textbox.InputWrapper>
          </Textbox.Root>
          <Textbox.Root
            label={t("editor.description")}
            isOptionalLabel
            className={styles.descriptionField}>
            <Textbox.InputWrapper className="input-secondary">
              <Textbox.Input
                value={draft.description}
                placeholder={t("editor.descriptionPlaceholder")}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              />
            </Textbox.InputWrapper>
          </Textbox.Root>
          <KindSelect
            className={styles.kindField}
            value={draft.kind}
            disabled={enumUses.length > 0}
            onChange={(kind) => setDraft({ ...draft, kind })}
          />
        </div>

        <div className={styles.body}>
          <aside className={styles.side}>
            <EnumSideList
              enums={enums}
              uses={uses}
              selectedId={definition.id}
              onSelect={onSelect}
              onCreate={onCreate}
            />
          </aside>

          <section className={styles.main} aria-label={t("editor.label")}>
            {enumUses.length > 0 && <p className={styles.note}>{t("editor.kindLocked")}</p>}
            <div className={styles.titleRow}>
              <h3 className={styles.valuesTitle}>
                {t("editor.values")}{" "}
                <span className={styles.valuesCount}>{draft.members.length}</span>
              </h3>
              <span className={styles.valuesHint}>{t("editor.valuesHint")}</span>
              <button
                type="button"
                className="secondary-button small-button"
                onClick={() => setPasting(true)}>
                <ClipboardPaste size={13} aria-hidden />
                {t("editor.paste")}
              </button>
            </div>
            <ValueRows
              kind={draft.kind}
              members={draft.members}
              onChange={(members) => setDraft({ ...draft, members })}
              onAdd={append}
            />
            {tried && issues.length > 0 && (
              <ul className={styles.issues} role="alert">
                {issues.map((code) => (
                  <li key={code}>{errorText(code)}</li>
                ))}
              </ul>
            )}
          </section>

          <section className={styles.panel} aria-label={t("panel.label")}>
            <Tabs
              value={panel}
              onValueChange={(value) => setPanel(value as PanelTab)}
              className={styles.tabs}>
              <Tabs.List label={t("panel.label")} className={styles.tabList}>
                <Tabs.Tab value="usedBy" className={styles.tab}>
                  {t("panel.usedBy")}
                  <Tabs.Count>{enumUses.length}</Tabs.Count>
                </Tabs.Tab>
                <Tabs.Tab value="database" className={styles.tab}>
                  {t("panel.database")}
                </Tabs.Tab>
                <Tabs.Tab value="preview" className={styles.tab}>
                  <Eye size={13} aria-hidden />
                  {t("panel.preview")}
                </Tabs.Tab>
              </Tabs.List>
              <Tabs.Panel value="usedBy" className={styles.tabBody}>
                <UsedByPanel uses={enumUses} projectRef={projectRef} />
              </Tabs.Panel>
              <Tabs.Panel value="database" className={styles.tabBody}>
                <DatabaseSyncPanel
                  projectId={projectId}
                  definition={definition}
                  draft={shown}
                  dirty={dirty}
                />
              </Tabs.Panel>
              <Tabs.Panel value="preview" className={styles.tabBody}>
                <EnumPreview definition={shown} />
              </Tabs.Panel>
            </Tabs>
          </section>
        </div>

        <footer className={styles.footer}>
          <button type="button" className={styles.deleteButton} onClick={() => setDeleting(true)}>
            <Trash2 size={14} aria-hidden />
            {t("delete.action")}
          </button>
          <span className={styles.footerNote}>
            {t("footer.values", { count: draft.members.length })}
          </span>
          {dirty && <span className={styles.unsaved}>{t("footer.unsaved")}</span>}
          <span className={styles.spacer} />
          <button
            type="button"
            className="secondary-button medium-button"
            disabled={update.isPending}
            onClick={() => {
              if (!dirty) return onSelect(null);
              setTried(false);
              setDraft(baseline);
            }}>
            {dirty ? t("footer.discard") : t("footer.close")}
          </button>
          <button
            type="button"
            className="cta-button medium-button"
            disabled={!dirty || update.isPending}
            onClick={save}>
            {update.isPending ? tCommon("action.saving") : t("footer.save")}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
