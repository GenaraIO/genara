"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Checkbox, Modal, Select, Textbox } from "@/components/ui";
import { errorText, translate, useT } from "@/i18n";
import type { DataTypeResponse } from "@core/schemas/data-type";
import type { EnumResponse } from "@core/schemas/enum";
import type { TableResponse } from "@core/schemas/table";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useTableMutations } from "../../hooks";
import { listLinkUpdates, listTablesFor, orderWithTargets, planFields, tableForDataType, type FieldPlan } from "../../from-data-types";
import { draftIssues, suggestedName } from "../../model";
import styles from "./FromDataTypesModal.module.scss";

type Props = {
  projectId: string;
  databaseId: string;
  tables: TableResponse[];
  databases: { id: string; name: string }[];
  dataTypes: DataTypeResponse[];
  enums?: EnumResponse[];
  onCancel: () => void;
  onCreated: (tables: TableResponse[]) => void;
};

const NO_ENUMS: EnumResponse[] = [];
const fieldTypeOf = (field: DataTypeResponse["fields"][number]) => `${field.type}${field.isArray ? "[]" : ""}`;

/** Data types stay DTOs: their fields are copied as columns into new tables, one per type, nothing links back. */
export default function FromDataTypesModal({ projectId, databaseId, tables, databases, dataTypes, enums = NO_ENUMS, onCancel, onCreated }: Props) {
  const t = useT("table");
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [skipped, setSkipped] = useState<Record<string, string[]>>({});
  const [typedNames, setTypedNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const { create, replace } = useTableMutations(projectId);
  const picked = pickedIds.flatMap((id) => dataTypes.filter((each) => each.id === id));
  const { ordered, neededBy } = orderWithTargets(picked, dataTypes, tables);

  // Each draft counts the ones before it as taken, so two picks never suggest or keep the same name, and a reference finds the table of an earlier draft.
  let taken = tables;
  const drafts = ordered.map((dataType) => {
    const skippedNames = skipped[dataType.id] ?? [];
    const plans = planFields(dataType, dataTypes, taken, databaseId, enums);
    const kept = plans.filter((plan) => !skippedNames.includes(plan.field.name) && plan.kind !== "list" && plan.kind !== "join").length;
    const name = typedNames[dataType.id] ?? suggestedName(dataType.name, databaseId, taken);
    const body = tableForDataType(dataType, name, skippedNames, databaseId, taken, dataTypes, enums);
    const issues = kept > 0 ? draftIssues(body, "", databaseId, taken, databases, enums) : [];
    taken = [...taken, { ...body, id: `picked-${dataType.id}`, databaseId } as unknown as TableResponse];
    const extraTables = plans.filter((plan) => !skippedNames.includes(plan.field.name) && (plan.kind === "list" || plan.kind === "join")).length;
    return { dataType, plans, kept, name, body, issues, extraTables, neededBy: neededBy.get(dataType.id), addsKey: kept > 0 && body.columns.length > kept };
  });
  const targetName = (plan: FieldPlan, tableName: string) => {
    if (plan.kind === "join") return `${tableName}_${plan.target.tableName}`;
    if (plan.kind === "list") return `${tableName}_${plan.column.name}`;
    return plan.column.name;
  };
  const planType = (plan: FieldPlan) => {
    if (plan.kind === "list") return t("fromType.ownTable");
    if (plan.kind === "join") return t("fromType.joinTable");
    if (plan.kind === "reference" && plan.target) return t("fromType.refTo", { type: plan.column.type, table: plan.target.tableName });
    if (plan.kind === "reference") return t("fromType.refUnlinked", { type: plan.column.type });
    return `${plan.column.type}${plan.column.nullable ? t("fromType.nullable") : ""}`;
  };
  const planTitle = (plan: FieldPlan) => {
    if (plan.kind === "list") return t("fromType.listTable");
    if (plan.kind === "join") return t("fromType.joinTitle");
    if (plan.kind === "json") return t("fromType.json");
    return undefined;
  };
  const ready = drafts.length > 0 && drafts.every((draft) => draft.kept > 0 && draft.issues.length === 0);
  // A list or join table has two columns: the key of its owner and the value or the other key.
  const tableCount = drafts.reduce((sum, draft) => sum + 1 + draft.extraTables, 0);
  const columnCount = drafts.reduce((sum, draft) => sum + draft.body.columns.length + draft.extraTables * 2, 0);

  const toggle = (dataTypeId: string, fieldName: string) =>
    setSkipped((current) => {
      const own = current[dataTypeId] ?? [];
      return { ...current, [dataTypeId]: own.includes(fieldName) ? own.filter((each) => each !== fieldName) : [...own, fieldName] };
    });

  // One after another, targets first: a refused table stops the run, the ones already created leave the selection.
  const createTables = async () => {
    setBusy(true);
    const made: TableResponse[] = [];
    const mains: { dataTypeId: string; table: TableResponse }[] = [];
    for (const draft of drafts) {
      try {
        const skippedNames = skipped[draft.dataType.id] ?? [];
        const existing = [...tables, ...made];
        const body = tableForDataType(draft.dataType, draft.name, skippedNames, databaseId, existing, dataTypes, enums);
        const table = await create.mutateAsync({ ...body, databaseId });
        made.push(table);
        for (const extra of listTablesFor(table, draft.dataType, [...existing, table], dataTypes, skippedNames)) made.push(await create.mutateAsync(extra));
        mains.push({ dataTypeId: draft.dataType.id, table });
      } catch (e) {
        toast.error(apiErrorMessage(e, "ERR_CLIENT_TABLE_SAVE_FAILED"));
        break;
      }
    }
    try {
      const linkable = mains.map((each) => ({ table: each.table, dataType: drafts.find((draft) => draft.dataType.id === each.dataTypeId)!.dataType }));
      for (const update of listLinkUpdates(linkable, dataTypes, [...tables, ...made])) await replace.mutateAsync(update);
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_TABLE_SAVE_FAILED"));
    }
    setBusy(false);
    if (made.length === 1) toast.success(translate("table", "toast.created", { name: made[0]!.name }));
    if (made.length > 1) toast.success(translate("table", "toast.createdMany", { count: made.length }));
    if (mains.length === drafts.length) return onCreated(mains.map((each) => each.table));
    setPickedIds((current) => current.filter((id) => !mains.some((each) => each.dataTypeId === id)));
  };

  return (
    <Modal open onOpenChange={(open) => !open && onCancel()}>
      <Modal.Content className={styles.content}>
        <Modal.Header>
          <h2 className={styles.title}>{t("fromType.title")}</h2>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body className={styles.body}>
          <Select.Root label={t("fromType.dataTypes")}>
            <Select.Input
              ariaLabel={t("fromType.dataTypes")}
              placeholder={t("fromType.pick")}
              values={pickedIds}
              onValuesChange={setPickedIds}
              maxVisibleChips={6}
              options={dataTypes.map((each) => ({ value: each.id, label: each.name, hint: t("fromType.fields", { count: each.fields.length }) }))}>
              <Select.Search placeholder={t("fromType.search")} />
              <Select.Options emptyText={t("fromType.noMatch")} />
            </Select.Input>
          </Select.Root>

          {drafts.length === 0 && <p className={styles.note}>{t("fromType.empty")}</p>}

          {drafts.map(({ dataType, plans, name, issues, addsKey, neededBy: requiredBy }) => (
            <section key={dataType.id} className={styles.draft} aria-label={dataType.name}>
              <div className={styles.draftHead}>
                <span className={styles.typeName} title={dataType.name}>
                  {dataType.name}
                </span>
                <ArrowRight size={13} className={styles.arrow} aria-hidden />
                <Textbox.Root label={t("name")} errorText={issues[0] ? errorText(issues[0]) : undefined}>
                  <Textbox.InputWrapper className="input-secondary" hasError={issues.length > 0}>
                    <Textbox.Input
                      value={name}
                      placeholder={t("fromType.placeholder")}
                      onChange={(event) => setTypedNames((current) => ({ ...current, [dataType.id]: event.target.value }))}
                    />
                  </Textbox.InputWrapper>
                </Textbox.Root>
              </div>

              <div className={styles.mapping} role="table" aria-label={t("fromType.mappingOf", { name: dataType.name })}>
                <div className={styles.headRow} role="row">
                  <span role="columnheader" aria-label={t("fromType.include")} />
                  <span role="columnheader">{t("fromType.field")}</span>
                  <span role="columnheader">{t("head.type")}</span>
                  <span role="columnheader" aria-hidden />
                  <span role="columnheader">{t("column")}</span>
                  <span role="columnheader">{t("fromType.sqlType")}</span>
                </div>
                {plans.map((plan) => {
                  const { field } = plan;
                  const included = !(skipped[dataType.id] ?? []).includes(field.name);
                  return (
                    <div key={field.name} className={included ? styles.row : styles.rowSkipped} role="row">
                      <span role="cell">
                        <Checkbox>
                          <Checkbox.Input
                            aria-label={t("fromType.includeField", { name: field.name })}
                            checked={included}
                            onChange={() => toggle(dataType.id, field.name)}
                          />
                          <Checkbox.Indicator />
                        </Checkbox>
                      </span>
                      <span role="cell" className={styles.mono} title={field.name}>
                        {field.name}
                      </span>
                      <span role="cell" className={styles.type} title={fieldTypeOf(field)}>
                        {fieldTypeOf(field)}
                      </span>
                      <span role="cell" className={styles.arrow} aria-hidden>
                        <ArrowRight size={13} />
                      </span>
                      <span role="cell" className={styles.mono} title={targetName(plan, name)}>
                        {targetName(plan, name)}
                      </span>
                      <span role="cell" className={styles.sqlType} title={planTitle(plan)}>
                        {planType(plan)}
                      </span>
                    </div>
                  );
                })}
                {plans.length === 0 && <p className={styles.note}>{t("fromType.noFields")}</p>}
              </div>

              {requiredBy && (
                <p className={styles.note}>{t("fromType.addedBy", { names: requiredBy.join(", ") })}</p>
              )}
              {addsKey && (
                <p className={styles.note}>
                  {t.rich("fromType.addsKey", { code: (chunks) => <code>{chunks}</code> })}
                </p>
              )}
            </section>
          ))}

          <p className={styles.note}>{t("fromType.note")}</p>
        </Modal.Body>
        <Modal.Footer className={styles.footer}>
          <span className={styles.summary} title={drafts.length === 1 ? drafts[0]!.name || undefined : undefined}>
            {tableCount === 1 && drafts[0]!.kept > 0
              ? t("fromType.summary", { name: drafts[0]!.name || t("fromType.aTable"), count: columnCount })
              : tableCount > 1
                ? t("fromType.summaryMany", { count: tableCount, columns: columnCount })
                : ""}
          </span>
          <button type="button" className="secondary-button medium-button" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="button" className="cta-button medium-button" disabled={!ready || busy} onClick={createTables}>
            {busy ? t("creating") : tableCount > 1 ? t("createMany", { count: tableCount }) : t("create")}
          </button>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
