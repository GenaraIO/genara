"use client";

import { Textbox } from "@/components/ui";
import { AssistantFieldButton, useAssistantField } from "@/features/assistant";
import type { FormErrors } from "./types";
import { CreateProjectInput, projectSchema } from "@/schemas/project";
import { fieldLimits } from "@/utils/validation";
import { useT } from "@/i18n";

const LIMITS = fieldLimits(projectSchema.shape);

//TODO: change DetailsStepProps to smth else
interface DetailsStepProps {
  projectData: CreateProjectInput;
  errors: FormErrors;
  onChange: <K extends keyof CreateProjectInput>(key: K, value: CreateProjectInput[K]) => void;
}

export default function DetailsStep({ projectData: form, errors, onChange }: DetailsStepProps) {
  const t = useT("project");

  useAssistantField({
    id: "project.name",
    label: t("field.name"),
    group: t("assistantGroup"),
    value: form.name,
    onChange: (value) => onChange("name", value),
  });
  useAssistantField({
    id: "project.description",
    label: t("field.description"),
    group: t("assistantGroup"),
    description: t("field.descriptionHint"),
    value: form.description ?? "",
    onChange: (value) => onChange("description", value),
    multiline: true,
  });

  return (
    <>
      <Textbox.Root label={t("create.nameLabel")} errorText={errors.name}>
        <Textbox.InputWrapper className="input-secondary" hasError={!!errors.name}>
          <Textbox.Input
            placeholder={t("create.namePlaceholder")}
            value={form.name}
            onChange={(e) => onChange("name", e.target.value)}
          />
        </Textbox.InputWrapper>
        <Textbox.Counter limit={LIMITS.name} />
      </Textbox.Root>

      <Textbox.Root label={t("create.slugLabel")} errorText={errors.slug}>
        <Textbox.InputWrapper className="input-secondary" hasError={!!errors.slug}>
          <Textbox.Input
            placeholder="my-awesome-project"
            value={form.slug}
            onChange={(e) => onChange("slug", e.target.value)}
          />
        </Textbox.InputWrapper>
        <Textbox.Counter limit={LIMITS.slug} />
      </Textbox.Root>

      <Textbox.Root
        label={t("create.descriptionLabel")}
        isOptionalLabel
        errorText={errors.description}>
        <AssistantFieldButton fieldId="project.description" label={t("create.descriptionAssist")} />
        <Textbox.TextArea
          className="base-input text-area--default"
          rows={8}
          placeholder={t("create.descriptionPlaceholder")}
          value={form.description}
          onChange={(e) => onChange("description", e.target.value)}
          aria-invalid={!!errors.description}
        />
        <Textbox.Counter limit={LIMITS.description} />
      </Textbox.Root>
    </>
  );
}
