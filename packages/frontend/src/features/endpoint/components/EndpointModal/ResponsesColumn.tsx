import { useState } from "react";
import { ArrowLeft, Plus, X } from "lucide-react";
import styles from "./EndpointModal.module.scss";
import { Select, Textbox } from "@/components/ui";
import { useT } from "@/i18n";
import StatusCodeDialog from "./StatusCodeDialog";
import DataTypeFieldsPopover from "./DataTypeFieldsPopover";
import { httpStatus, httpStatusColorVar } from "@/utils/httpStatus";
import type { DataTypeResponse } from "@core/schemas/data-type";
import type { ResponseDataType } from "@core/schemas/endpoint";

const LIST_PREFIX = "list:";

interface Props {
  dataTypes: DataTypeResponse[];
  fieldTypeOptions: { label: string; value: string }[];
  responseDataTypes: ResponseDataType[];
  takenStatusCodes: Set<number>;
  errors: Record<number, string>;
  onAdd: (httpStatusCode: number) => void;
  onRemove: (httpStatusCode: number) => void;
  onDataTypeChange: (httpStatusCode: number, dataTypeId: string, isPredefinedDataType?: boolean, isArray?: boolean) => void;
  onCreateType: (httpStatusCode: number) => void;
}

export default function ResponsesColumn({
  dataTypes,
  fieldTypeOptions,
  responseDataTypes,
  takenStatusCodes,
  errors,
  onAdd,
  onRemove,
  onDataTypeChange,
  onCreateType,
}: Props) {
  const t = useT("endpoint");
  const [picking, setPicking] = useState(false);
  const tType = useT("dataType");
  const predefinedValues = new Set(fieldTypeOptions.map((option) => option.value));
  const typeOptions = [
    ...fieldTypeOptions.flatMap((option) => [
      { ...option, group: tType("group.predefined") },
      { value: `${LIST_PREFIX}${option.value}`, label: t("listOf", { type: option.label }), group: tType("group.predefined") },
    ]),
    ...dataTypes.map((dt) => ({ value: dt.id, label: dt.name, group: tType("group.yours") })),
  ];

  return (
    <div className={styles.column}>
      <div className={styles.columnHead}>
        <p className={styles.columnTitle}>
          <ArrowLeft size={14} className={styles.columnArrow} />
          {t("responses.title")}
        </p>
        <button
          type="button"
          className="secondary-button small-button"
          onClick={() => setPicking(true)}>
          <Plus size={13} />
          {t("responses.add")}
        </button>
      </div>

      {responseDataTypes.map((entry) => {
        const status = httpStatus(entry.httpStatusCode);
        const error = errors[entry.httpStatusCode];
        const selectedType = entry.isPredefinedDataType
          ? undefined
          : dataTypes.find((dt) => dt.id === entry.dataTypeId);
        return (
          <div
            key={entry.httpStatusCode}
            className={`${styles.responseCard} ${error ? styles.responseCardError : ""}`.trim()}>
            <span
              className={styles.statusBadge}
              style={
                {
                  "--status-color": `var(${httpStatusColorVar(entry.httpStatusCode)})`,
                } as React.CSSProperties
              }>
              {entry.httpStatusCode}
            </span>
            <div className={styles.responseBody}>
              <div className={styles.responseHead}>
                <span className={styles.responseLabel}>{status?.label ?? t("responses.custom")}</span>
                <button
                  type="button"
                  className={styles.responseRemove}
                  onClick={() => onRemove(entry.httpStatusCode)}
                  aria-label={t("responses.remove", { code: entry.httpStatusCode })}>
                  <X size={14} />
                </button>
              </div>
              <div className={styles.slotRow}>
                <Select.Input
                  className={`${styles.responseSelect} ${styles.slotSelect}`}
                  ariaLabel={t("responses.typeFor", { code: entry.httpStatusCode })}
                  hasError={!!error}
                  value={
                    entry.isPredefinedDataType
                      ? `${entry.isArray ? LIST_PREFIX : ""}${(entry.dataTypeId ?? "").toLowerCase()}`
                      : (entry.dataTypeId ?? "")
                  }
                  onValueChange={(value) => {
                    const base = value.startsWith(LIST_PREFIX) ? value.slice(LIST_PREFIX.length) : value;
                    if (!predefinedValues.has(base)) return onDataTypeChange(entry.httpStatusCode, value);
                    onDataTypeChange(entry.httpStatusCode, base.toUpperCase(), true, base !== value);
                  }}
                  options={typeOptions}
                  placeholder={t("selectType")}>
                  <Select.Search placeholder={t("searchTypes")} />
                  <Select.Options />
                  <Select.Footer
                    icon={<Plus size={13} />}
                    onSelect={() => onCreateType(entry.httpStatusCode)}>
                    {t("newType")}
                  </Select.Footer>
                </Select.Input>
                {selectedType && (
                  <DataTypeFieldsPopover
                    dataType={selectedType}
                    fieldTypeOptions={fieldTypeOptions}
                  />
                )}
              </div>
              {error && <Textbox.Error className={styles.responseError}>{error}</Textbox.Error>}
            </div>
          </div>
        );
      })}

      <button type="button" className="secondary-button small-button" onClick={() => setPicking(true)}>
        <Plus size={14} />
        {responseDataTypes.length === 0 ? t("responses.addFirst") : t("responses.add")}
      </button>

      {picking && (
        <StatusCodeDialog
          takenStatusCodes={takenStatusCodes}
          onPick={onAdd}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}
