"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { X } from "lucide-react";
import styles from "./ServiceModal.module.scss";
import FrameworkPicker from "./FrameworkPicker";
import DeleteServiceDialog from "../DeleteServiceDialog/DeleteServiceDialog";
import { Modal, Textbox, useModalDialog, useModalDraft } from "@/components/ui";
import {
  PluginMark,
  PluginPicker,
  covers,
  filterFrameworkPlugins,
  findServiceFramework,
  listElementPlugins,
  listFrameworks,
  listJoiningPlugins,
  listSelection,
  pickDefaultFramework,
  readLanguage,
  useElementPlugins,
  useListedElements,
  usePlugins,
} from "@/features/plugin";
import { useServiceMutations } from "../../hooks";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { projectRef, ROUTES } from "@/utils/routes";
import { withLeadingSlash } from "@/utils/urlPath";
import type { ServiceResponse } from "../../types";
import { createServiceSchema } from "@core/schemas/service";
import { fieldLimits } from "@/utils/validation";

const LIMITS = fieldLimits(createServiceSchema.shape);

// Stands in for the id a new service gets.
const NEW_SERVICE_ID = "new";

interface Props {
  projectId: string;
  service?: ServiceResponse;
  initialName?: string;
  // Fires only on create, so a caller that opened this from a picker can select the new service.
  onCreated?: (service: ServiceResponse) => void;
  onClose: () => void;
}

function useBuildPluginHref() {
  const params = useParams<{ projectSlug: string }>();
  if (!params?.projectSlug) return undefined;
  const ref = projectRef(params.projectSlug);
  return () => ROUTES.projectPlugins(ref);
}

export default function ServiceModal({
  projectId,
  service,
  initialName = "",
  onCreated,
  onClose,
}: Props) {
  const isEdit = Boolean(service);
  const { create: createService, update: updateService } = useServiceMutations(projectId);
  const isSubmitting = createService.isPending || updateService.isPending;
  const buildPluginHref = useBuildPluginHref();

  const draft = useModalDraft(`service:${projectId}:${service?.id ?? `new:${initialName}`}`);
  const [name, setName] = draft.field("name", service?.name ?? initialName);
  const [description, setDescription] = draft.field("description", service?.description ?? "");
  const [baseUrl, setBaseUrl] = draft.field("baseUrl", service?.baseUrl ?? "");
  const discard = () => {
    draft.discard();
    onClose();
  };

  const { data: plugins = [], isPending: pluginsPending, isError: pluginsFailed } = usePlugins(projectId);
  const pluginStatus = pluginsFailed ? "unavailable" : pluginsPending ? "loading" : "ready";
  const elementPlugins = useElementPlugins(projectId);
  const elements = useListedElements(projectId);
  const servicePlugins = listElementPlugins(plugins, "service");
  const newService = { type: "service" as const, id: NEW_SERVICE_ID };

  const frameworks = listFrameworks(plugins);
  const initialFramework = service ? findServiceFramework(plugins, service.id)?.id : pickDefaultFramework(plugins, listJoiningPlugins(plugins, newService, elements));
  // null until the user touches it: neither choice can be computed before the catalog answers.
  const [pickedFramework, setPickedFramework] = draft.field<string | null>("framework", null);
  const frameworkId = pickedFramework ?? initialFramework;
  const framework = frameworks.find((f) => f.id === frameworkId);
  const { pickable } = filterFrameworkPlugins(plugins, frameworkId);
  const [pickedPlugins, setPickedPlugins] = draft.field<string[] | null>("plugins", null);
  const ownPlugins = service ? listSelection(servicePlugins, service.id) : listJoiningPlugins(plugins, newService, elements, frameworkId);
  const selectedPlugins = (pickedPlugins ?? ownPlugins).filter((id) => pickable.some((plugin) => plugin.id === id));

  // An unchanged framework on an existing service leaves plugins the picker hides as they are.
  const keepHidden = () =>
    service && frameworkId === initialFramework
      ? servicePlugins.filter((p) => covers(p, service.id) && !pickable.some((shown) => shown.id === p.id)).map((p) => p.id)
      : [];
  const buildSelection = () => [
    ...new Set([...(frameworkId ? [frameworkId] : []), ...filterFrameworkPlugins(plugins, frameworkId).required, ...selectedPlugins, ...keepHidden()]),
  ];

  const t = useT("service");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Needs the new service's id; a failure leaves what the service got by itself, so report it.
  const savePlugins = async (id: string) => {
    if (pluginStatus !== "ready") return;
    try {
      await elementPlugins.save({ type: "service", id }, buildSelection());
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_PLUGIN_SAVE_FAILED"));
    }
  };

  const handleSubmit = async () => {
    if (!name.trim()) return;
    setFieldErrors({});
    try {
      if (isEdit && service) {
        await updateService.mutateAsync({
          id: service.id,
          // A PATCH keeps what it does not receive, so an emptied field is sent empty.
          data: {
            name: name.trim(),
            description: description.trim(),
            baseUrl: baseUrl.trim() || null,
          },
        });
        await savePlugins(service.id);
      } else {
        const created = await createService.mutateAsync({
          name: name.trim(),
          description: description.trim() || undefined,
          baseUrl: baseUrl.trim() || undefined,
        });
        await savePlugins(created.id);
        onCreated?.(created);
      }
      toast.success(translate("service", isEdit ? "toast.saved" : "toast.created", { name: name.trim() }));
      discard();
    } catch (e) {
      // Backend validation errors render below their fields; anything else as toast.
      const errors = apiFieldErrors(e);
      if (Object.keys(errors).length > 0) {
        setFieldErrors(errors);
      } else {
        toast.error(
          apiErrorMessage(
            e,
            isEdit ? "ERR_CLIENT_SERVICE_UPDATE_FAILED" : "ERR_CLIENT_SERVICE_CREATE_FAILED",
          ),
        );
      }
    }
  };

  const dialog = useModalDialog(onClose);
  const pluginCount = selectedPlugins.length;

  return (
    <dialog className={styles.backdrop} {...dialog}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div>
            <p className={styles.eyebrow}>{isEdit ? t("eyebrow.edit") : t("eyebrow.new")}</p>
            <h2 className={styles.title}>{isEdit ? t("title.edit") : t("title.new")}</h2>
          </div>
          <button className={styles.closeButton} onClick={onClose} aria-label={t("close")}>
            <X size={16} />
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.basics}>
            <Textbox.Root label={t("name")} errorText={fieldErrors.name}>
              <Textbox.InputWrapper className="input-secondary" hasError={!!fieldErrors.name}>
                <Textbox.Input
                  placeholder={t("namePlaceholder")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-invalid={!!fieldErrors.name}
                  autoFocus
                />
              </Textbox.InputWrapper>
              <Textbox.Counter limit={LIMITS.name} />
            </Textbox.Root>

            <Textbox.Root label={t("baseUrl")} isOptionalLabel errorText={fieldErrors.baseUrl}>
              <Textbox.InputWrapper className="input-secondary" hasError={!!fieldErrors.baseUrl}>
                <Textbox.Input
                  className={styles.mono}
                  placeholder="/api/catalog"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(withLeadingSlash(e.target.value))}
                  aria-invalid={!!fieldErrors.baseUrl}
                />
              </Textbox.InputWrapper>
              {!fieldErrors.baseUrl && <Textbox.Helper>{t("baseUrlHelper")}</Textbox.Helper>}
              <Textbox.Counter limit={LIMITS.baseUrl} />
            </Textbox.Root>

            <div className={styles.fullRow}>
              <Textbox.Root label={t("description")} isOptionalLabel errorText={fieldErrors.description}>
                <Textbox.TextArea
                  rows={3}
                  className="input-secondary"
                  placeholder={t("descriptionPlaceholder")}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
                <Textbox.Counter limit={LIMITS.description} />
              </Textbox.Root>
            </div>
          </div>

          <FrameworkPicker
            frameworks={frameworks}
            selected={frameworkId}
            status={pluginStatus}
            disabled={isSubmitting}
            buildPluginHref={buildPluginHref}
            onChange={setPickedFramework}
          />

          <PluginPicker
            plugins={pickable}
            selected={selectedPlugins}
            status={pluginStatus}
            disabled={isSubmitting}
            title={
              framework
                ? t.rich(
                    "plugins.titleFor",
                    {
                      framework: (chunks) => (
                        <span className={styles.frameworkName}>
                          <PluginMark pluginId={framework.id} size={15} />
                          {chunks}
                        </span>
                      ),
                    },
                    { name: framework.name },
                  )
                : undefined
            }
            subtitle={t("plugins.subtitle")}
            action={
              buildPluginHref && (
                <Link href={buildPluginHref()} className={styles.headerLink}>
                  {t("plugins.browse")}
                </Link>
              )
            }
            onChange={setPickedPlugins}
          />
        </div>

        <div className={styles.footer}>
          {service && (
            <Modal.Delete disabled={isSubmitting}>
              {(close) => <DeleteServiceDialog projectId={projectId} service={service} onClose={close} onDeleted={discard} />}
            </Modal.Delete>
          )}
          <span className={styles.summary}>
            {framework && (
              <>
                <PluginMark pluginId={framework.id} size={14} />
                <span className={styles.summaryText}>
                  {[
                    framework.name,
                    framework.language ? readLanguage(framework.language).label : undefined,
                    t("summary.plugins", { count: pluginCount }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </>
            )}
          </span>
          <div className={styles.footerActions}>
            <button className="secondary-button medium-button" onClick={discard}>
              {t("cancel")}
            </button>
            <button
              className="cta-button medium-button"
              onClick={handleSubmit}
              disabled={!name.trim() || isSubmitting}>
              {isSubmitting
                ? isEdit
                  ? t("saving")
                  : t("creating")
                : isEdit
                  ? t("saveChanges")
                  : t("create")}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
