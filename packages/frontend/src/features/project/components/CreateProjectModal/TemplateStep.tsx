"use client";

import { Check, FileText, LineChart } from "lucide-react";
import modalStyles from "./page-modal.module.scss";
import { CreateProjectInput } from "@core/schemas/project";
import { PROJECT_TEMPLATES } from "@core/utils/constants";
import { useT, type MessageKey } from "@/i18n";

type TemplateId = (typeof PROJECT_TEMPLATES)[number]["id"];

const TEMPLATE_ICONS: Record<TemplateId, React.ReactNode> = {
  blank: <FileText size={16} />,
  "portfolio-pulse": <LineChart size={16} />,
};

interface TemplateStepProps {
  projectData: CreateProjectInput;
  onChange: <K extends keyof CreateProjectInput>(key: K, value: CreateProjectInput[K]) => void;
}

// Reuses the architecture card styles: same two-column grid, same selected state.
export default function TemplateStep({ projectData: form, onChange }: TemplateStepProps) {
  const t = useT("project");
  return (
    <div>
      <p className={modalStyles.sectionLabel}>{t("template.label")}</p>
      <div className={modalStyles.archGrid}>
        {PROJECT_TEMPLATES.map((template) => {
          const selected = form.template === template.id;
          return (
            <button
              key={template.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange("template", template.id)}
              className={`${modalStyles.archCard} ${selected ? modalStyles.archCardSelected : ""}`}>
              <span className={modalStyles.archCardIcon}>{TEMPLATE_ICONS[template.id]}</span>
              <span className={modalStyles.archCardBody}>
                <span className={modalStyles.archCardName}>
                  {t(`template.${template.id}` as MessageKey<"project">)}
                </span>
                <span className={modalStyles.archCardDesc}>
                  {t(`template.${template.id}Desc` as MessageKey<"project">)}
                </span>
              </span>
              <span
                className={modalStyles.archCardCheck}
                style={{ visibility: selected ? "visible" : "hidden" }}>
                <Check size={10} />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
