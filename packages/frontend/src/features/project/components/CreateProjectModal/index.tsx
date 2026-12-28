"use client";

import { useState } from "react";
import { Rocket } from "lucide-react";
import { Modal } from "@/components/ui";
import { useModalContext } from "@/components/ui/Modal/Modal";
import { CreateProjectInput, projectSchema } from "@core/schemas/project";
import { useProjectDefaults, useProjectMutations } from "../../hooks";
import { apiErrorCode, apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { resolveErrorText, useT } from "@/i18n";
import { validate } from "@/utils/validation";
import { toast } from "@/store/toastStore";
import modalStyles from "./page-modal.module.scss";
import DetailsStep from "./DetailsStep";
import StackStep from "./Architecture";
import TemplateStep from "./TemplateStep";
import { FormErrors } from "./types";

function toSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s]+/g, "-")
    .replace(/-+/g, "-");
}

export default function CreateProjectModal({
  initialTemplate = "blank",
}: {
  initialTemplate?: CreateProjectInput["template"];
}) {
  const t = useT("project");
  const tCommon = useT("common");
  const [projectData, setProjectData] = useState<CreateProjectInput>({
    name: "",
    slug: "",
    description: "",
    architecture: "microservice",
    template: initialTemplate,
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  // The folder follows the slug (<root>/<slug>) until the person types one of their own.
  const [folderManuallyEdited, setFolderManuallyEdited] = useState(false);
  const folderRoot = useProjectDefaults().data?.folderRoot;
  const suggestedFolder = (slug: string): string => (folderRoot ? `${folderRoot.replace(/\/+$/, "")}/${slug || "…"}` : "");
  const folder = folderManuallyEdited ? (projectData.folder ?? "") : suggestedFolder(projectData.slug);
  const { close } = useModalContext();
  const { create: createProject } = useProjectMutations();
  const isSubmitting = createProject.isPending;

  const setField = <K extends keyof CreateProjectInput>(key: K, value: CreateProjectInput[K]) => {
    if (key === "folder") {
      setFolderManuallyEdited(true);
      setProjectData((prev) => ({ ...prev, folder: value as string }));
      setErrors((prev) => ({ ...prev, folder: undefined }));
      return;
    }
    if (key === "slug") {
      setSlugManuallyEdited(true);
      setProjectData((prev) => ({ ...prev, slug: value as string }));
      setErrors((prev) => ({ ...prev, slug: undefined }));
      return;
    }

    if (key === "name" && !slugManuallyEdited) {
      const autoSlug = toSlug(value as string);
      setProjectData((prev) => ({ ...prev, name: value as string, slug: autoSlug }));
      setErrors((prev) => ({ ...prev, name: undefined, slug: undefined }));
      return;
    }

    setProjectData((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const validateStep = (): boolean => {
    const result = validate(projectSchema, projectData);
    if (!result.success) setErrors(result.errors as FormErrors);
    return result.success;
  };

  const handleSubmit = async () => {
    if (!validateStep()) return;
    try {
      // An untouched folder is left to the server, which names it after the project; with a slug of the person's own it goes along as shown.
      const sendsFolder = folderManuallyEdited || (slugManuallyEdited && folder !== "");
      await createProject.mutateAsync({ ...projectData, folder: sendsFolder ? folder : undefined });
      toast.success(t("create.created", { name: projectData.name }));
      close();
    } catch (e) {
      const fieldErrors = apiFieldErrors(e) as FormErrors;
      if (Object.keys(fieldErrors).length > 0) {
        setErrors(fieldErrors);
        // P2002 names no field, but the project's only unique is the slug: put it on the slug.
      } else if (apiErrorCode(e) === "ERR_ALREADY_IN_USE") {
        setErrors({ slug: resolveErrorText("ERR_PROJECT_SLUG_EXISTS") });
      } else {
        toast.error(apiErrorMessage(e, "ERR_CLIENT_PROJECT_CREATE_FAILED"));
      }
    }
  };

  return (
    <Modal.Content className={modalStyles.modalContent}>
      <Modal.Header>
        <div>
          <h2 className={modalStyles.modalHeaderTitle}>{t("create.title")}</h2>
          <p className={modalStyles.modalHeaderDescription}>{t("create.lead")}</p>
        </div>
        <Modal.Close />
      </Modal.Header>

      <Modal.Body className={modalStyles.modalBody}>
        <DetailsStep projectData={{ ...projectData, folder }} errors={errors} onChange={setField} />
        <TemplateStep projectData={projectData} onChange={setField} />
        <StackStep projectData={projectData} onChange={setField} />
      </Modal.Body>

      <Modal.Footer>
        <button className={`secondary-button ${modalStyles.modalFooterButtons}`} onClick={close}>
          {tCommon("action.cancel")}
        </button>

        <button
          className={`cta-button ${modalStyles.modalFooterContinueButton}`}
          disabled={isSubmitting}
          onClick={handleSubmit}>
          {isSubmitting ? (
            tCommon("action.creating")
          ) : (
            <>
              <Rocket size={16} /> {t("create.submit")}
            </>
          )}
        </button>
      </Modal.Footer>
    </Modal.Content>
  );
}
