import { Info, Plus, TriangleAlert } from "lucide-react";
import styles from "./EndpointModal.module.scss";
import { Select, Textbox } from "@/components/ui";
import { useT } from "@/i18n";
import { HTTP_METHODS } from "@core/utils/constants";
import { withLeadingSlash } from "@/utils/urlPath";
import type { GluedPathParam } from "./endpointParameters";
import { createEndpointSchema } from "@core/schemas/endpoint";
import { fieldLimits } from "@/utils/validation";

const LIMITS = fieldLimits(createEndpointSchema.shape);

interface ServiceOption {
  id: string;
  name: string;
}

interface Props {
  services: ServiceOption[];
  serviceId: string;
  onServiceChange: (value: string) => void;
  onCreateService: () => void;
  method: string;
  onMethodChange: (value: string) => void;
  path: string;
  onPathChange: (value: string) => void;
  hint: string;
  gluedParams: GluedPathParam[];
  fieldErrors: Record<string, string>;
}

export function ServiceField({
  services,
  serviceId,
  onServiceChange,
  onCreateService,
}: Pick<Props, "services" | "serviceId" | "onServiceChange" | "onCreateService">) {
  const t = useT("endpoint");
  return (
    <div className={styles.serviceField}>
      <label className={styles.fieldLabel} htmlFor="endpoint-service">
        {t("service.label")}
      </label>
      <Select.Input
        id="endpoint-service"
        className={styles.serviceSelect}
        value={serviceId}
        onValueChange={onServiceChange}
        placeholder={t("service.select")}
        options={services.map((service) => ({ value: service.id, label: service.name }))}>
        <Select.Search placeholder={t("service.search")} />
        <Select.Options emptyText={services.length === 0 ? t("service.none") : t("service.noMatch")} />
        <Select.Footer icon={<Plus size={13} />} onSelect={onCreateService}>
          {t("service.new")}
        </Select.Footer>
      </Select.Input>
      <span className={styles.fieldHelper}>{t("service.helper")}</span>
    </div>
  );
}

export default function ServiceRouteSection({
  method,
  onMethodChange,
  path,
  onPathChange,
  hint,
  gluedParams,
  fieldErrors,
}: Omit<Props, "services" | "serviceId" | "onServiceChange" | "onCreateService">) {
  const t = useT("endpoint");
  return (
    <div className={styles.routeBlock}>
      <div className={styles.routeRow}>
        <div className={styles.methodField}>
          <span className={styles.fieldLabel}>{t("route")}</span>
          <div className={styles.methodTabs} role="tablist" aria-label={t("httpMethod")}>
            {HTTP_METHODS.map((httpMethod) => (
              <button
                key={httpMethod}
                type="button"
                role="tab"
                aria-selected={httpMethod === method}
                data-method={httpMethod}
                className={`${styles.methodTab} ${httpMethod === method ? styles.methodTabActive : ""}`}
                onClick={() => onMethodChange(httpMethod)}>
                {httpMethod}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.pathField}>
          <label className={styles.fieldLabel} htmlFor="endpoint-path">
            {t("path")}
          </label>
          <Textbox.InputWrapper className={styles.pathInputWrapper} hasError={!!fieldErrors.path}>
            <Textbox.Input
              id="endpoint-path"
              className={styles.pathInput}
              placeholder="/api/resource/:id"
              value={path}
              onChange={(event) => onPathChange(withLeadingSlash(event.target.value))}
              aria-invalid={!!fieldErrors.path}
            />
          </Textbox.InputWrapper>
          <Textbox.Counter limit={LIMITS.path} value={path} />
          <Textbox.Error className={styles.pathError}>{fieldErrors.path}</Textbox.Error>
          {gluedParams.map((param) => (
            <span key={param.name} className={styles.pathWarning}>
              <TriangleAlert size={13} className={styles.pathWarningIcon} />
              <span>
                {t.rich(
                  "glued",
                  { code: (chunks) => <code>{chunks}</code> },
                  { param: param.name, prefix: param.prefix },
                )}
              </span>
            </span>
          ))}
        </div>
      </div>

      <p className={styles.methodHint}>
        <Info size={14} className={styles.methodHintIcon} />
        <span>{hint}</span>
      </p>
    </div>
  );
}
