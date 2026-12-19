import { ParameterLocation } from "@genara-io/model";
import { ArrowRight, Lock, Plus, X } from "lucide-react";
import styles from "./EndpointModal.module.scss";
import { parameterLocationLabel, REQUEST_LOCATIONS, locationState } from "./endpointParameters";
import { Select } from "@/components/ui";
import { useT } from "@/i18n";
import DataTypeFieldsPopover from "./DataTypeFieldsPopover";
import type { DataTypeResponse } from "@core/schemas/data-type";

interface Props {
  method: string;
  dataTypes: DataTypeResponse[];
  parameterDataTypeIds: Partial<Record<ParameterLocation, string>>;
  pathParams: string[];
  pathParamTypes: Record<string, string>;
  fieldTypeOptions: { label: string; value: string }[];
  pathLinkedTypeName?: string;
  onSelect: (location: ParameterLocation, dataTypeId: string) => void;
  onPathParamTypeChange: (paramName: string, type: string) => void;
  onUnlinkPathType: () => void;
  onCreatePathType: () => void;
  onCreateType: (location: ParameterLocation) => void;
}

export default function RequestColumn({
  method,
  dataTypes,
  parameterDataTypeIds,
  pathParams,
  pathParamTypes,
  fieldTypeOptions,
  pathLinkedTypeName,
  onSelect,
  onPathParamTypeChange,
  onUnlinkPathType,
  onCreatePathType,
  onCreateType,
}: Props) {
  const t = useT("endpoint");
  const typeOptions = dataTypes.map((dt) => ({ value: dt.id, label: dt.name }));

  return (
    <div className={styles.column}>
      <p className={styles.columnTitle}>
        <ArrowRight size={14} className={styles.columnArrow} />
        {t("request.title")}
      </p>

      <div className={styles.slot}>
        <div className={styles.slotHead}>
          <span className={styles.slotLabelPath}>{t("request.path")}</span>
          <span className={styles.slotMeta}>{t("request.fromRoute")}</span>
        </div>
        {pathParams.length === 0 ? (
          <p className={styles.slotEmpty}>
            {t.rich("request.pathEmpty", {
              code: (chunks) => <code className={styles.inlineCode}>{chunks}</code>,
            })}
          </p>
        ) : (
          <>
            <div className={styles.pathChips}>
              {pathParams.map((paramName) => (
                <span key={paramName} className={styles.pathChip}>
                  <code className={styles.pathChipName}>:{paramName}</code>
                  <Select.Input
                    className={styles.pathChipType}
                    ariaLabel={t("request.typeOf", { name: paramName })}
                    value={pathParamTypes[paramName] ?? "string"}
                    onValueChange={(value) => onPathParamTypeChange(paramName, value)}
                    options={fieldTypeOptions}
                  />
                </span>
              ))}
            </div>
            {pathLinkedTypeName ? (
              <span className={styles.linkedType}>
                {t.rich(
                  "request.savedAs",
                  { name: (chunks) => <span className={styles.linkedTypeName}>{chunks}</span> },
                  { type: pathLinkedTypeName },
                )}
                <button
                  type="button"
                  className={styles.linkedTypeUnlink}
                  onClick={onUnlinkPathType}
                  aria-label={t("request.unlink")}>
                  <X size={12} />
                </button>
              </span>
            ) : (
              <button type="button" className={styles.slotAction} onClick={onCreatePathType}>
                <Plus size={12} />
                {t("request.createFromPath")}
              </button>
            )}
          </>
        )}
      </div>

      {REQUEST_LOCATIONS.map((location) => {
        const { meta, lockedReason } = locationState(location, method, parameterDataTypeIds);
        const selected = parameterDataTypeIds[location] ?? "";
        const selectedType = dataTypes.find((dt) => dt.id === selected);

        return (
          <div className={styles.slot} key={location}>
            <div className={styles.slotHead}>
              <label className={styles.slotLabel} htmlFor={`endpoint-param-${location}`}>
                {parameterLocationLabel(location)}
              </label>
              {meta && <span className={styles.slotMeta}>{meta}</span>}
            </div>
            {lockedReason ? (
              <p className={styles.slotLocked}>
                <Lock size={12} />
                {lockedReason}
              </p>
            ) : (
              <div className={styles.slotRow}>
                <Select.Input
                  id={`endpoint-param-${location}`}
                  className={styles.slotSelect}
                  value={selected}
                  onValueChange={(value) => onSelect(location, value)}
                  options={typeOptions}
                  placeholder={t("selectType")}>
                  <Select.Search placeholder={t("searchTypes")} />
                  <Select.Options />
                  <Select.Footer icon={<Plus size={13} />} onSelect={() => onCreateType(location)}>
                    {t("newType")}
                  </Select.Footer>
                </Select.Input>
                {selectedType && (
                  <DataTypeFieldsPopover
                    dataType={selectedType}
                    fieldTypeOptions={fieldTypeOptions}
                  />
                )}
                {selected && (
                  <button
                    type="button"
                    className={styles.slotClear}
                    onClick={() => onSelect(location, "")}
                    aria-label={t("request.clear", { location: parameterLocationLabel(location) })}>
                    <X size={14} />
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
