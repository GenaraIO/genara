"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { X } from "lucide-react";
import { AssistantFieldButton, useAssistantField } from "@/features/assistant";
import styles from "./ServiceModal.module.scss";
import FrameworkPicker from "./FrameworkPicker";
import { Textbox, useModalDialog, useModalDraft } from "@/components/ui";
import {
  PluginMark,
  ServicePluginPicker,
  appliesToServices,
  covers,
  currentSelection,
  filterFrameworkPlugins,
  findServiceFramework,
  listFrameworks,
  pickDefaultFramework,
  readLanguage,
  scopeUpdates,
  servicePlugins,
  usePluginMutations,
  usePlugins,
} from "@/features/plugin";
import { useServiceMutations, useServices } from "../../hooks";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { projectRef, ROUTES } from "@/utils/routes";
import { withLeadingSlash } from "@/utils/urlPath";
import type { ServiceResponse } from "../../types";
import { createServiceSchema } from "@/schemas/service";
import { fieldLimits } from "@/utils/validation";

const LIMITS = fieldLimits(createServiceSchema.shape);

// Stands in for the id a new service gets; covers() only asks whether a plugin applies to all.
const NEW_SERVICE_ID = "";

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
  const { data: existingServices = [] } = useServices(projectId);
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
  const { update: updatePlugin } = usePluginMutations(projectId);
  const scopedPlugins = servicePlugins(plugins);
  const serviceId = service?.id ?? NEW_SERVICE_ID;
  const otherServiceIds = existingServices.map((s) => s.id).filter((id) => id !== service?.id);

  const frameworks = listFrameworks(plugins);
  const initialFramework = service ? findServiceFramework(plugins, service.id)?.id : pickDefaultFramework(plugins);
  // null until the user touches it: neither choice can be computed before the catalog answers.
  const [pickedFramework, setPickedFramework] = draft.field<string | null>("framework", null);
  const frameworkId = pickedFramework ?? initialFramework;
  const framework = frameworks.find((f) => f.id === frameworkId);
  const { pickable } = filterFrameworkPlugins(plugins, frameworkId);
  const [pickedPlugins, setPickedPlugins] = draft.field<string[] | null>("plugins", null);
  const selectedPlugins = (pickedPlugins ?? currentSelection(scopedPlugins, service?.id)).filter((id) =>
    pickable.some((plugin) => plugin.id === id),
  );

  // An unchanged framework on an existing service leaves plugins the picker hides as they are.
  const keepHidden = (candidate: string | undefined) =>
    isEdit && candidate === initialFramework
      ? scopedPlugins
          .filter((p) => covers(p, serviceId) && !pickable.some((shown) => shown.id === p.id))
          .map((p) => p.id)
      : [];
  const buildSelection = (candidate: string | undefined, picked: string[]) => {
    const own = filterFrameworkPlugins(plugins, candidate);
    return [
      ...new Set([
        ...(candidate ? [candidate] : []),
        ...own.required,
        ...picked.filter((id) => own.pickable.some((p) => p.id === id)),
        ...keepHidden(candidate),
      ]),
    ];
  };
  const planScope = (candidate: string | undefined, id: string) =>
    scopeUpdates({
      plugins: scopedPlugins,
      selected: buildSelection(candidate, selectedPlugins),
      serviceId: id,
      otherServiceIds,
    });
  const frameworkIds = frameworks.map((f) => f.id);
  const blockedFrameworks = frameworks
    .filter((f) => planScope(f.id, serviceId).blocked.some((id) => frameworkIds.includes(id)))
    .map((f) => f.id);

  const t = useT("service");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useAssistantField({
    id: "service.name",
    label: t("assistant.name"),
    group: t("assistant.group"),
    value: name,
    onChange: setName,
  });
  useAssistantField({
    id: "service.description",
    label: t("assistant.description"),
    group: t("assistant.group"),
    description: t("assistant.descriptionHint"),
    value: description,
    onChange: setDescription,
    multiline: true,
  });

  // A framework the project lacks is installed for this service only, its new hard dependencies too.
  const installFramework = async (id: string) => {
    if (!framework || framework.enabled) return;
    const installed = await updatePlugin.mutateAsync({
      pluginId: framework.id,
      data: { enabled: true, serviceIds: [id] },
    });
    const pulled = (installed?.alsoEnabled ?? []).filter((dependency) =>
      plugins.some((p) => p.manifest.id === dependency && appliesToServices(p.manifest)),
    );
    for (const dependency of pulled) {
      await updatePlugin.mutateAsync({ pluginId: dependency, data: { serviceIds: [id] } });
    }
  };

  // Needs the new service's id; a failure leaves the project's default scope, so report it.
  const applyPluginScope = async (id: string) => {
    const { updates } = planScope(frameworkId, id);
    // Dropping the old framework first: the backend refuses two frameworks on one service, even for a moment.
    const drops = updates.filter((update) => !update.serviceIds.includes(id));
    const adds = updates.filter((update) => update.serviceIds.includes(id));

    try {
      for (const update of drops) {
        await updatePlugin.mutateAsync({ pluginId: update.pluginId, data: { serviceIds: update.serviceIds } });
      }
      await installFramework(id);
      for (const update of adds) {
        await updatePlugin.mutateAsync({
          pluginId: update.pluginId,
          data: { serviceIds: update.serviceIds },
        });
      }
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
        await applyPluginScope(service.id);
      } else {
        const created = await createService.mutateAsync({
          name: name.trim(),
          description: description.trim() || undefined,
          baseUrl: baseUrl.trim() || undefined,
        });
        await applyPluginScope(created.id);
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
                <AssistantFieldButton fieldId="service.description" label={t("assistant.button")} />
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
            blocked={blockedFrameworks}
            status={pluginStatus}
            disabled={isSubmitting}
            buildPluginHref={buildPluginHref}
            onChange={setPickedFramework}
          />

          <ServicePluginPicker
            plugins={pickable}
            selected={selectedPlugins}
            otherServiceIds={otherServiceIds}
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
