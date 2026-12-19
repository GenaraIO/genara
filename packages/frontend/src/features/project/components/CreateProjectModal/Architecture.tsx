"use client";

import { Activity, Box, Check, Network, Zap } from "lucide-react";
import modalStyles from "./page-modal.module.scss";
import { CreateProjectInput } from "@core/schemas/project";
import { ARCHITECTURES } from "@core/utils/constants";
import { useT, type MessageKey } from "@/i18n";

type ArchitectureId = (typeof ARCHITECTURES)[number]["id"];

//TODO: outsource architecture and tags to API in case we want to make them dynamic in the future
const ARCHITECTURE_META: Record<
  ArchitectureId,
  { icon: React.ReactNode; disabled: boolean }
> = {
  microservice: {
    icon: <Network size={16} />,
    disabled: false,
  },
  monolith: {
    icon: <Box size={16} />,
    disabled: true,
  },
  serverless: {
    icon: <Zap size={16} />,
    disabled: true,
  },
  "event-driven": {
    icon: <Activity size={16} />,
    disabled: true,
  },
};

interface StackStepProps {
  projectData: CreateProjectInput;
  onChange: <K extends keyof CreateProjectInput>(key: K, value: CreateProjectInput[K]) => void;
}

export default function StackStep({ projectData: form, onChange }: StackStepProps) {
  const t = useT("project");
  return (
    <>
      <div>
        <p className={modalStyles.sectionLabel}>{t("arch.label")}</p>
        <div className={modalStyles.archGrid}>
          {ARCHITECTURES.map((arch) => {
            const meta = ARCHITECTURE_META[arch.id];
            const selected = form.architecture === arch.id;
            return (
              <button
                key={arch.id}
                type="button"
                disabled={meta.disabled}
                onClick={() => !meta.disabled && onChange("architecture", arch.id)}
                className={`${modalStyles.archCard} ${selected ? modalStyles.archCardSelected : ""} ${meta.disabled ? modalStyles.archCardDisabled : ""}`}>
                <span className={modalStyles.archCardIcon}>{meta.icon}</span>
                <span className={modalStyles.archCardBody}>
                  <span className={modalStyles.archCardName}>
                    {t(`arch.${arch.id}` as MessageKey<"project">)}
                  </span>
                  <span className={modalStyles.archCardDesc}>
                    {t(`arch.${arch.id}Desc` as MessageKey<"project">)}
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
    </>
  );
}
