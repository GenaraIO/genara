"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ChipGroup, Modal, type ChipGroupCustom } from "@/components/ui";
import {
  PROJECT_TAG_MAX_LENGTH,
  PROJECT_TAGS_MAX,
  projectTagSchema,
  projectUpdateSchema,
  type ProjectUpdateInput,
} from "@core/schemas/project";
import { toast } from "@/store/toastStore";
import { apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { validate, zodIssueText, type FieldErrors } from "@/utils/validation";
import { useProject, useProjectMutations } from "../../hooks";
import type { ProjectResponse } from "../../types";
import RepositoryLayoutSettings from "../RepositoryLayoutSettings/RepositoryLayoutSettings";
import ChangeSlugModal from "./ChangeSlugModal";
import { FALLBACK_FIELD_ERROR_CODE, intlLocale, useT } from "@/i18n";
import styles from "./ProjectGeneralSettings.module.scss";

interface ProjectGeneralSettingsProps {
  projectId: string;
}

const sameTags = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((tag, index) => tag === b[index]);

const buildTagGroup = (tags: string[], onChange: (next: string[]) => void, placeholder: string): ChipGroupCustom => ({
  entries: tags,
  max: PROJECT_TAGS_MAX,
  maxLength: PROJECT_TAG_MAX_LENGTH,
  placeholder,
  onRemove: (value) => onChange(tags.filter((tag) => tag !== value)),
  onAdd: (value) => {
    const parsed = projectTagSchema.safeParse(value);
    if (!parsed.success) return zodIssueText(parsed.error.issues[0], FALLBACK_FIELD_ERROR_CODE);
    if (!tags.includes(parsed.data)) onChange([...tags, parsed.data]);
    return null;
  },
});

const createdOn = (iso: string) =>
  new Date(iso).toLocaleDateString(intlLocale(), { day: "numeric", month: "short", year: "numeric" });

export default function ProjectGeneralSettings({ projectId }: ProjectGeneralSettingsProps) {
  const t = useT("project");
  const { data: project } = useProject(projectId);
  if (!project) return <p className={styles.loading}>{t("danger.loading")}</p>;
  // Keyed by updatedAt: a saved or refetched project resets the draft to what the server holds.
  return <GeneralForm key={project.updatedAt} project={project} />;
}

function GeneralForm({ project }: { project: ProjectResponse }) {
  const t = useT("project");
  const tCommon = useT("common");
  const router = useRouter();
  const pathname = usePathname();
  const { update } = useProjectMutations();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");
  const [tags, setTags] = useState<string[]>(project.tags ?? []);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [slugOpen, setSlugOpen] = useState(false);

  const clearError = (field: string) =>
    setErrors((prev) => {
      const next = { ...prev };
      delete next[field];
      return next;
    });

  const changes: ProjectUpdateInput = {
    ...(name !== project.name && { name }),
    ...(description !== (project.description ?? "") && { description }),
    ...(!sameTags(tags, project.tags ?? []) && { tags }),
  };
  const dirty = Object.keys(changes).length > 0;
  const saving = update.isPending;

  const discard = () => {
    setName(project.name);
    setDescription(project.description ?? "");
    setTags(project.tags ?? []);
    setErrors({});
  };

  const save = async () => {
    const result = validate(projectUpdateSchema, changes);
    if (!result.success) {
      setErrors(result.errors);
      return;
    }
    try {
      await update.mutateAsync({ projectId: project.id, data: result.data });
      toast.success(t("general.saved"));
    } catch (e) {
      const fieldErrors = apiFieldErrors(e);
      if (Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
      else toast.error(apiErrorMessage(e, "ERR_CLIENT_PROJECT_UPDATE_FAILED"));
    }
  };

  const moveTo = (slug: string) => {
    const base = `/project/${project.slug}`;
    const rest = pathname.startsWith(base) ? pathname.slice(base.length) : "";
    router.replace(`/project/${slug}${rest}${window.location.search}`);
  };

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(project.id);
      toast.info(t("general.idCopied"));
    } catch {
      // Clipboard denied: the ID stays visible to select by hand.
    }
  };

  return (
    <div className={styles.general}>
      <header className={styles.header}>
        <div>
          <h2 className={styles.title}>{t("general.title")}</h2>
          <p className={styles.subtitle}>{t("general.subtitle")}</p>
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            className="secondary-button small-button"
            onClick={discard}
            disabled={!dirty || saving}>
            {tCommon("action.discard")}
          </button>
          <button
            type="button"
            className="cta-button small-button"
            onClick={save}
            disabled={!dirty || saving}>
            {saving ? tCommon("action.saving") : tCommon("action.saveChanges")}
          </button>
        </div>
      </header>

      <section className={styles.block} aria-labelledby="general-project">
        <h3 className={styles.eyebrow} id="general-project">
          {t("general.project")}
        </h3>

        <div className={styles.nameRow}>
          <div className={styles.iconField}>
            <span className={styles.label}>{t("general.icon")}</span>
            <span className={styles.icon} aria-hidden="true">
              {(name.trim()[0] ?? project.name[0] ?? "?").toUpperCase()}
            </span>
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="project-name">
              {t("general.name")}
            </label>
            <input
              id="project-name"
              className={`${styles.input} ${errors.name ? styles.inputError : ""}`}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                clearError("name");
              }}
              disabled={saving}
              aria-invalid={!!errors.name}
            />
            {errors.name && (
              <p className={styles.fieldError} role="alert">
                {errors.name}
              </p>
            )}
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.label} id="project-slug-label">
            {t("general.slug")}
          </span>
          <div className={styles.slugRow} aria-labelledby="project-slug-label">
            <span className={styles.slugValue}>
              {project.slug}
            </span>
            <button type="button" className={styles.linkButton} onClick={() => setSlugOpen(true)}>
              {t("general.change")}
            </button>
          </div>
          <p className={styles.help}>
            {t("general.slugHelpOwner")}
          </p>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="project-description">
            {t("general.description")}
          </label>
          <textarea
            id="project-description"
            className={`${styles.input} ${styles.textarea} ${errors.description ? styles.inputError : ""}`}
            value={description}
            rows={2}
            onChange={(event) => {
              setDescription(event.target.value);
              clearError("description");
            }}
            disabled={saving}
            aria-invalid={!!errors.description}
          />
          {errors.description ? (
            <p className={styles.fieldError} role="alert">
              {errors.description}
            </p>
          ) : (
            <p className={styles.help}>{t("general.descriptionHelp")}</p>
          )}
        </div>

        <ChipGroup
          id="project-tags"
          label={t("general.tags")}
          optional
          hint={t("general.tagsHelp")}
          options={[]}
          selected={[]}
          onToggle={() => undefined}
          custom={buildTagGroup(
            tags,
            (next) => {
              setTags(next);
              clearError("tags");
            },
            t("general.tagsPlaceholder"),
          )}
          error={errors.tags}
          disabled={saving}
        />

        <div className={styles.idRow}>
          <span className={styles.idLabel}>{t("general.id")}</span>
          <code className={styles.idValue}>{project.id}</code>
          <button type="button" className={styles.linkButton} onClick={copyId}>
            {tCommon("action.copy")}
          </button>
          <span className={styles.created}>
            {t("general.createdOn", { date: createdOn(project.createdAt) })}
          </span>
        </div>
      </section>

      <section className={styles.block} aria-labelledby="general-layout">
        <h3 className={styles.eyebrow} id="general-layout">
          {t("general.layout")} <span className={styles.eyebrowNote}>{t("general.layoutNote")}</span>
        </h3>
        <RepositoryLayoutSettings projectId={project.id} projectSlug={project.slug} />
      </section>

      <Modal open={slugOpen} onOpenChange={setSlugOpen}>
        {slugOpen && (
          <ChangeSlugModal
            projectId={project.id}
            currentSlug={project.slug}
            onChanged={moveTo}
          />
        )}
      </Modal>
    </div>
  );
}
