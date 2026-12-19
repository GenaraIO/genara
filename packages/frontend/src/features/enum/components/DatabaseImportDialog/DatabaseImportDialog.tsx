"use client";

import { useRef, useState } from "react";
import { ChevronDown, Cylinder, Search } from "lucide-react";
import { Checkbox, Modal, Textbox } from "@/components/ui";
import { errorText, useT, type ErrorCode } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import type { EnumResponse } from "@core/schemas/enum";
import { useEnumDatabase, useEnumMutations } from "../../hooks";
import type { EnumCandidate } from "../../database";
import { buildEnumBody, buildMemberKey, collectEnumDraftIssues, type EnumDraft } from "../../model";
import { parsePastedValues } from "../../paste";
import EnumChips from "../EnumChips/EnumChips";
import styles from "./DatabaseImportDialog.module.scss";

type Props = {
  projectId: string;
  candidates: EnumCandidate[];
  /** Names of the enums the project already has. */
  takenNames: string[];
  onClose: () => void;
  onImported: (saved: EnumResponse[]) => void;
};

type ColumnPick = { name: string; values: string };
type RowErrors = { name?: ErrorCode; values?: ErrorCode };

const SEARCH_FROM = 8;
const NAME_CODES: ErrorCode[] = ["ERR_CLIENT_ENUM_NAME_REQUIRED", "ERR_CLIENT_ENUM_NAME_INVALID"];

const buildKey = (candidate: EnumCandidate) => `${candidate.tableId}.${candidate.columnId}`;
const formatPath = (candidate: EnumCandidate) => `${candidate.table}.${candidate.column}`;

function buildDraft(candidate: EnumCandidate, pick: ColumnPick): EnumDraft {
  return {
    name: pick.name,
    description: "",
    kind: candidate.kind,
    members: parsePastedValues(pick.values, candidate.kind, [], { keepValues: true }).map(
      (member) => ({ key: buildMemberKey(), ...member, description: "" }),
    ),
  };
}

// A name used by an existing enum or by an earlier pick in this dialog counts as taken.
function collectRowErrors(draft: EnumDraft, taken: Set<string>): RowErrors {
  const issues = collectEnumDraftIssues(draft);
  const errors: RowErrors = {};
  const nameCode = issues.find((code) => NAME_CODES.includes(code));
  if (nameCode) errors.name = nameCode;
  else if (taken.has(draft.name.trim().toLowerCase())) errors.name = "ERR_ENUM_NAME_TAKEN";
  if (draft.members.length === 0) errors.values = "ERR_CLIENT_ENUM_IMPORT_VALUES_REQUIRED";
  else {
    const valueCode = issues.find((code) => !NAME_CODES.includes(code));
    if (valueCode) errors.values = valueCode;
  }
  return errors;
}

/** Text and number columns of the modelled databases, turned into enums and linked in one go. */
export default function DatabaseImportDialog({
  projectId,
  candidates,
  takenNames,
  onClose,
  onImported,
}: Props) {
  const t = useT("enum");
  const tCommon = useT("common");
  const { create } = useEnumMutations(projectId);
  const { link, nameDatabase } = useEnumDatabase(projectId);
  const [picks, setPicks] = useState<Record<string, ColumnPick>>({});
  const [query, setQuery] = useState("");
  const [showOthers, setShowOthers] = useState(
    () => !candidates.some((candidate) => candidate.suggested),
  );
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const rows = useRef(new Map<string, HTMLDivElement>());

  const chosen = candidates.filter((candidate) => picks[buildKey(candidate)]);
  const taken = new Set(takenNames.map((name) => name.toLowerCase()));
  const drafts = chosen.map((candidate) => {
    const draft = buildDraft(candidate, picks[buildKey(candidate)]!);
    const errors = collectRowErrors(draft, taken);
    taken.add(draft.name.trim().toLowerCase());
    return { candidate, draft, errors };
  });
  const errorsByKey = new Map(drafts.map(({ candidate, errors }) => [buildKey(candidate), errors]));
  const faulty = drafts.filter(({ errors }) => errors.name || errors.values);

  const needle = query.trim().toLowerCase();
  const matches = (candidate: EnumCandidate) =>
    !needle || formatPath(candidate).toLowerCase().includes(needle);
  const suggested = candidates.filter((candidate) => candidate.suggested && matches(candidate));
  const others = candidates.filter((candidate) => !candidate.suggested && matches(candidate));
  const othersOpen = showOthers || needle.length > 0 || suggested.length === 0;

  const toggle = (candidate: EnumCandidate) =>
    setPicks((current) => {
      const key = buildKey(candidate);
      if (current[key])
        return Object.fromEntries(Object.entries(current).filter(([each]) => each !== key));
      return {
        ...current,
        [key]: { name: candidate.enumName, values: candidate.knownValue ?? "" },
      };
    });

  const update = (candidate: EnumCandidate, patch: Partial<ColumnPick>) =>
    setPicks((current) => ({
      ...current,
      [buildKey(candidate)]: { ...current[buildKey(candidate)]!, ...patch },
    }));

  const revealFirstProblem = () => {
    const first = faulty[0];
    if (!first) return;
    const key = buildKey(first.candidate);
    if (!first.candidate.suggested) setShowOthers(true);
    requestAnimationFrame(() => {
      const row = rows.current.get(key);
      row?.scrollIntoView?.({ block: "center", behavior: "smooth" });
      row?.querySelector<HTMLInputElement>("[aria-invalid='true']")?.focus({ preventScroll: true });
    });
  };

  const submit = async () => {
    setTried(true);
    if (faulty.length > 0) return revealFirstProblem();
    setBusy(true);
    const saved: EnumResponse[] = [];
    try {
      for (const { candidate, draft } of drafts) {
        const created = await create.mutateAsync(buildEnumBody(draft));
        await link(candidate.tableId, candidate.columnId, created.id);
        saved.push(created);
      }
      onImported(saved);
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_ENUM_SAVE_FAILED"));
      if (saved.length > 0) onImported(saved);
    } finally {
      setBusy(false);
    }
  };

  const renderRow = (candidate: EnumCandidate) => {
    const key = buildKey(candidate);
    const pick = picks[key];
    const path = formatPath(candidate);
    const errors = (tried && errorsByKey.get(key)) || {};
    const preview = pick
      ? parsePastedValues(pick.values, candidate.kind, [], { keepValues: true })
      : [];
    return (
      <div
        key={key}
        ref={(element) => {
          if (element) rows.current.set(key, element);
          else rows.current.delete(key);
        }}
        className={`${styles.row} ${pick ? styles.rowPicked : ""} ${errors.name || errors.values ? styles.rowFaulty : ""}`}>
        <Checkbox className={styles.pick}>
          <Checkbox.Input
            aria-label={t("import.pick", { column: path })}
            checked={!!pick}
            onChange={() => toggle(candidate)}
          />
          <Checkbox.Indicator />
          <Checkbox.Label className={styles.pickLabel}>
            <span className={styles.path}>{path}</span>
            <span className={styles.meta}>
              <Cylinder size={12} aria-hidden />
              {nameDatabase(candidate.databaseId)} · {t(`import.columnType_${candidate.kind}`)}
            </span>
          </Checkbox.Label>
        </Checkbox>
        {pick && (
          <div className={styles.fields}>
            <Textbox.Root
              label={t("import.name")}
              errorText={errors.name && errorText(errors.name)}>
              <Textbox.InputWrapper className="input-secondary" hasError={!!errors.name}>
                <Textbox.Input
                  className={styles.mono}
                  aria-invalid={!!errors.name}
                  value={pick.name}
                  onChange={(event) => update(candidate, { name: event.target.value })}
                />
              </Textbox.InputWrapper>
            </Textbox.Root>
            <Textbox.Root
              label={t("import.values")}
              errorText={errors.values && errorText(errors.values)}>
              <Textbox.InputWrapper className="input-secondary" hasError={!!errors.values}>
                <Textbox.Input
                  className={styles.mono}
                  aria-invalid={!!errors.values}
                  placeholder={t(`import.valuesPlaceholder_${candidate.kind}`)}
                  value={pick.values}
                  onChange={(event) => update(candidate, { values: event.target.value })}
                />
              </Textbox.InputWrapper>
            </Textbox.Root>
            <p className={styles.hint}>{t("import.valuesHint")}</p>
            {preview.length > 0 && (
              <EnumChips
                kind={candidate.kind}
                members={preview.map((member) => ({
                  name: member.name,
                  value: candidate.kind === "number" ? Number(member.value) : member.value,
                }))}
                limit={12}
              />
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content className={styles.content}>
        <Modal.Header className={styles.header}>
          <div>
            <h2 className={styles.title}>{t("import.title")}</h2>
            <p className={styles.subtitle}>{t("import.subtitle")}</p>
          </div>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body className={styles.body}>
          {candidates.length > SEARCH_FROM && (
            <Textbox.InputWrapper className={styles.search}>
              <Search size={15} aria-hidden />
              <Textbox.Input
                aria-label={t("import.search")}
                placeholder={t("import.search")}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </Textbox.InputWrapper>
          )}
          {suggested.length > 0 && (
            <section className={styles.group} aria-label={t("import.suggested")}>
              <h3 className={styles.groupTitle}>{t("import.suggested")}</h3>
              {suggested.map(renderRow)}
            </section>
          )}
          {others.length > 0 &&
            (othersOpen ? (
              <section className={styles.group} aria-label={t("import.others")}>
                <h3 className={styles.groupTitle}>{t("import.others")}</h3>
                {others.map(renderRow)}
              </section>
            ) : (
              <button type="button" className={styles.more} onClick={() => setShowOthers(true)}>
                <ChevronDown size={14} aria-hidden />
                {t("import.showOthers", { count: others.length })}
              </button>
            ))}
          {suggested.length === 0 && others.length === 0 && (
            <p className={styles.hint}>{t("import.noMatch")}</p>
          )}
        </Modal.Body>
        <Modal.Footer className={styles.footer}>
          {tried && faulty.length > 0 && (
            <p className={styles.issue} role="alert">
              {t("import.missing", { count: faulty.length })}
            </p>
          )}
          <span className={styles.spacer} />
          <button type="button" className="secondary-button medium-button" onClick={onClose}>
            {tCommon("action.cancel")}
          </button>
          <button
            type="button"
            className="cta-button medium-button"
            disabled={busy || chosen.length === 0}
            onClick={submit}>
            {busy ? tCommon("action.saving") : t("import.submit", { count: chosen.length })}
          </button>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
