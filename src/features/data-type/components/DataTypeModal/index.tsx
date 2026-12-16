"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronUp, Trash2, X } from "lucide-react";
import styles from "./DataTypeModal.module.scss";
import { Modal, Textbox } from "@/components/ui";
import { AssistantFieldButton, useAssistantField } from "@/features/assistant";
import { useDataTypeMutations, useDataTypes } from "../../hooks";
import DeleteDataTypeDialog from "../DeleteDataTypeDialog/DeleteDataTypeDialog";
import { useFieldTypeOptions } from "../../fieldTypes";
import { resolveErrorText } from "@/i18n";
import { buildInheritanceView, pickBaseNames } from "../../inheritance";
import { applyRuleSets, buildRuleSetLookup, buildTypeChangePatch } from "../../ruleSets";
import { buildRuleSetHref, useRuleSetMutations, useRuleSets } from "@/features/rule-set";
import { usePredefinedTypes } from "@/features/predefined-data-type";
import { useInstalledDeclarationContributors, usePluginDeclarationStyles } from "@/features/plugin";
import { apiErrorCode, apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { projectRef, ROUTES } from "@/utils/routes";
import { toast } from "@/store/toastStore";
import {
  DeclarationStyle,
  isEnumStyle,
  findApplicableConstraints,
  findApplicableFormats,
  findConstraintIssues,
  findDeclarationNotices,
  generatePreview,
  markUpdateFixes,
  missingStyleErrorCode,
  refFromStored,
  resolveDeclarationStyle,
  type DeclarationStyleRef,
  type DeclarationStyleState,
} from "./dataTypePreview";
import { errorText, translate, useT } from "@/i18n";
import { fieldLimits, nestedListErrors } from "@/utils/validation";
import { createDataTypeSchema, type DataTypeResponseField } from "@/schemas/data-type";
import { isValidTypeScriptIdentifier } from "@/utils/typeScriptIdentifier";
import BasedOnPicker from "../BasedOnPicker/BasedOnPicker";
import InheritedFields from "../InheritedFields/InheritedFields";
import FieldTable from "../FieldTable/FieldTable";
import FieldPanel from "../FieldPanel/FieldPanel";
import { findNewPatternIssue } from "../FieldPanel/rules";
import MobileFields from "../MobileFields/MobileFields";
import EmptyFields from "../EmptyFields/EmptyFields";
import PluginRecommendations from "../PluginRecommendations/PluginRecommendations";
import { useValidationPluginsHref } from "../PluginRecommendations/useValidationPluginsHref";
import ConstraintNotice from "./ConstraintNotice";
import DeclarationNotice from "./DeclarationNotice";
import DeclarationStylePicker from "./DeclarationStylePicker";
import { useFieldList } from "./useFieldList";
import { hasFormChanges, type FormValues } from "./formChanges";
import { useStylePlugin } from "./useStylePlugin";
import { useViewport } from "./useViewport";
import type { Field, PrefilledField, Props } from "./types";

const LIMITS = fieldLimits(createDataTypeSchema.shape);
const NEW_FIELD: Omit<PrefilledField, "name"> = {
  type: "string",
  isRequired: false,
  isArray: false,
};
// Server codes that name the base types rather than the request as a whole.
const BASE_ERROR_CODES = new Set([
  "ERR_DATA_TYPE_BASES_INVALID",
  "ERR_DATA_TYPE_BASE_NOT_FOUND",
  "ERR_DATA_TYPE_BASE_CYCLE",
]);

type StartField = Pick<
  DataTypeResponseField,
  "name" | "type" | "description" | "constraints" | "enumId" | "enumValues" | "ruleSetId"
> & {
  isRequired?: boolean;
  isNullable?: boolean;
  isArray?: boolean;
};

const buildPrefilledFields = (fields: StartField[] | undefined, withIds: boolean): Field[] =>
  (fields ?? []).map((f) => ({
    id: withIds ? crypto.randomUUID() : "",
    name: f.name,
    type: f.type,
    isRequired: f.isRequired ?? false,
    ...(f.isNullable ? { isNullable: true } : {}),
    isArray: f.isArray ?? false,
    description: f.description ?? undefined,
    ...(f.constraints ? { constraints: f.constraints } : {}),
    ...(f.enumId ? { enumId: f.enumId, enumValues: f.enumValues ?? undefined } : {}),
    ...(f.ruleSetId ? { ruleSetId: f.ruleSetId } : {}),
  }));

const stripFieldId = ({ id: _id, ...field }: Field): PrefilledField => field;

// A failed save that names the bases or a base's field list, never the request as a whole.
function pickBasesError(e: unknown, errors: Record<string, string>): string {
  const byField = Object.entries(errors).find(([key]) => key.split(".")[0] === "baseTypeIds")?.[1];
  if (byField) return byField;
  const code = apiErrorCode(e);
  return code && BASE_ERROR_CODES.has(code) ? resolveErrorText(code) : "";
}

function useDataTypeHref() {
  const params = useParams<{ projectSlug: string }>();
  if (!params?.projectSlug) return undefined;
  const ref = projectRef(params.projectSlug);
  return (dataTypeId: string) => ROUTES.projectDataTypeDetail(ref, dataTypeId);
}

function useRuleSetHref() {
  const params = useParams<{ projectSlug: string }>();
  if (!params?.projectSlug) return undefined;
  const ref = projectRef(params.projectSlug);
  return (ruleSetId?: string) => buildRuleSetHref(ref, ruleSetId);
}

function useStyleLabel(
  state: DeclarationStyleState,
  declaration: DeclarationStyleRef | undefined,
  stored: string,
) {
  const t = useT("dataType");
  if (state.kind === "plugin") return state.contributed.label;
  if (state.kind === "builtin")
    return isEnumStyle(declaration)
      ? t("style.enum")
      : t(`style.${state.style as "interface" | "type"}`);
  return stored;
}

export type { PrefilledField } from "./types";

export default function DataTypeModal({
  projectId,
  dataType,
  initialName,
  initialFields,
  onCreated,
  onClose,
}: Props) {
  const isEdit = !!dataType;
  const t = useT("dataType");
  const viewport = useViewport();
  const validationPluginsHref = useValidationPluginsHref(projectId);
  const buildTypeHref = useDataTypeHref();
  const buildSetHref = useRuleSetHref();
  const { data: projectDataTypes = [] } = useDataTypes(projectId);
  const { data: ruleSets } = useRuleSets(projectId);
  const { create: createRuleSet } = useRuleSetMutations(projectId);
  const ruleSetLookup = useMemo(() => buildRuleSetLookup(ruleSets ?? []), [ruleSets]);
  const [name, setName] = useState(dataType?.name ?? initialName ?? "");
  const [nameError, setNameError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, Record<string, string>>>({});
  const [description, setDescription] = useState(dataType?.description ?? "");
  const [baseTypeIds, setBaseTypeIds] = useState<string[]>(dataType?.baseTypeIds ?? []);
  const [basesError, setBasesError] = useState("");
  // Resolved below, not here: a style without a plugin id needs the loaded catalog to be placed.
  const storedStyle = dataType?.declarationStyle ?? DeclarationStyle.Interface;
  const storedStylePlugin = dataType?.declarationStylePlugin ?? undefined;
  const [picked, setPicked] = useState<DeclarationStyleRef | null>(null);
  const [declarationError, setDeclarationError] = useState("");

  useAssistantField({
    id: "data-type.name",
    label: t("assistant.name"),
    group: t("assistant.group"),
    value: name,
    onChange: setName,
  });
  useAssistantField({
    id: "data-type.description",
    label: t("assistant.description"),
    group: t("assistant.group"),
    description: t("assistant.descriptionHint"),
    value: description,
    onChange: setDescription,
    multiline: true,
  });


  const { typeOptions, vocabularyValues, pluginTypeOwners } = useFieldTypeOptions(
    projectId,
    dataType?.id,
  );

  const dropFieldErrors = (ids: string[]) =>
    setFieldErrors((prev) => {
      if (!ids.some((id) => prev[id])) return prev;
      return Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(id)));
    });

  const fieldList = useFieldList({
    initialFields: () => buildPrefilledFields(dataType?.fields ?? initialFields, true),
    onFieldsChanged: dropFieldErrors,
  });

  const shownName = name;
  const shownDescription = description;
  const shownFields = fieldList.fields;
  const shownBaseTypeIds = baseTypeIds;
  const changeBases = (ids: string[]) => {
    setBasesError("");
    setBaseTypeIds(ids);
  };
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState<"delete" | null>(null);
  const [newFieldId, setNewFieldId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelTab, setPanelTab] = useState<"field" | "preview">("field");
  const [isPanelOpen, setPanelOpen] = useState(true);
  const [isFieldScreenOpen, setFieldScreenOpen] = useState(false);
  const { isReservedName } = usePredefinedTypes();
  const { styles: contributedStyles, status: catalogStatus } =
    usePluginDeclarationStyles(projectId);
  const {
    installed: declarationContributors,
    latest: latestContributors,
    plugins: projectPlugins,
  } = useInstalledDeclarationContributors(projectId);
  const [recentPluginId, setRecentPluginId] = useState<string>();

  const storedRef = useMemo(
    () => refFromStored(storedStyle, storedStylePlugin, contributedStyles),
    [storedStyle, storedStylePlugin, contributedStyles],
  );
  const declaration = picked ?? storedRef;
  const isEnum = isEnumStyle(declaration);

  const styleState = useMemo(
    () => resolveDeclarationStyle(declaration, contributedStyles, catalogStatus),
    [declaration, contributedStyles, catalogStatus],
  );
  const styleLabel = useStyleLabel(styleState, declaration, storedStyle);
  const stylePlugin = useStylePlugin(
    projectPlugins,
    styleState.kind === "plugin" ? styleState.contributed.pluginId : undefined,
  );
  const styleUpdate = stylePlugin?.update;

  const inheritance = useMemo(
    () =>
      buildInheritanceView({
        dataTypeId: dataType?.id,
        baseTypeIds: shownBaseTypeIds,
        ownFields: shownFields.map(stripFieldId),
        dataTypes: projectDataTypes,
      }),
    [dataType?.id, shownBaseTypeIds, shownFields, projectDataTypes],
  );
  const baseNames = pickBaseNames(shownBaseTypeIds, projectDataTypes);
  const inheritedCount = inheritance.usedFields.length;
  // What the export writes: the inherited fields first, then the type's own, each with its set's rules.
  const previewFields = useMemo<Field[]>(
    () =>
      applyRuleSets(
        [
          ...inheritance.usedFields.map((field, index) => ({ ...field, id: `inherited:${index}` })),
          ...shownFields,
        ],
        ruleSetLookup,
      ),
    [inheritance.usedFields, shownFields, ruleSetLookup],
  );

  const { create: createDataType, update: updateDataType } = useDataTypeMutations(projectId);
  const isSubmitting = createDataType.isPending || updateDataType.isPending;

  const startRef = useRef<FormValues>(undefined);
  const formFields = fieldList.fields.map(({ id: _id, ...rest }) => rest);
  startRef.current ??= { name, description, declaration: null, fields: formFields };

  // A new type starts empty; once it had a field the table stays, so deleting the last one keeps its Undo bar.
  const [hasStartedFields, setStartedFields] = useState(isEdit);
  if (!hasStartedFields && shownFields.length > 0) setStartedFields(true);
  const showEmpty = !hasStartedFields;
  const mainRef = useRef<HTMLDivElement>(null);
  const focusAddRow = useRef(false);

  // The table replaces the empty state; typing goes on in its add row.
  useEffect(() => {
    if (showEmpty || !focusAddRow.current) return;
    focusAddRow.current = false;
    mainRef.current?.querySelector<HTMLElement>("[data-add-field]")?.focus();
  }, [showEmpty]);

  const selectedField = shownFields.find((f) => f.id === selectedId) ?? shownFields[0] ?? null;
  const selectedIndex = selectedField ? shownFields.indexOf(selectedField) : -1;

  const selectField = (id: string) => {
    setSelectedId(id);
    setPanelOpen(true);
  };
  const openFieldScreen = (id: string) => {
    setSelectedId(id);
    setFieldScreenOpen(true);
  };
  const stepField = (delta: number) => {
    const next = shownFields[selectedIndex + delta];
    if (next) setSelectedId(next.id);
  };

  const handleCopy = () => {
    if (styleState.kind === "missing" || styleState.kind === "loading") return;

    navigator.clipboard.writeText(
      generatePreview(shownName, styleState, previewFields, declarationContributors),
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Counted against the installed versions, as the export writes; an update names what it brings back.
  const constraintIssues = useMemo(() => {
    const fields = applyRuleSets(shownFields, ruleSetLookup);
    const installed = findConstraintIssues(styleState, fields, declarationContributors);
    if (!styleUpdate) return installed;
    return markUpdateFixes(installed, findConstraintIssues(styleState, fields, latestContributors), styleUpdate);
  }, [styleState, shownFields, ruleSetLookup, declarationContributors, latestContributors, styleUpdate]);

  // Inherited fields count too: a base's `class` clashes with this type's `class_` all the same.
  const declarationNotices = useMemo(
    () => findDeclarationNotices(styleState, previewFields, declarationContributors),
    [styleState, previewFields, declarationContributors],
  );

  const issueCountByName = useMemo(
    () => new Map([...constraintIssues].map(([name, skipped]) => [name, skipped.length])),
    [constraintIssues],
  );

  const updateField = (id: string, patch: Partial<Field>) => {
    const field = shownFields.find((f) => f.id === id);
    fieldList.update(id, field ? buildTypeChangePatch(field, patch, ruleSetLookup) : patch);
  };

  const addField = (fieldName: string) => {
    const id = fieldList.append({ ...NEW_FIELD, name: fieldName });
    setSelectedId(id);
    return id;
  };

  const addFirstField = (fieldName: string) => {
    focusAddRow.current = true;
    addField(fieldName);
  };

  const addFieldsFromEmpty = (fields: PrefilledField[]) => {
    const [first] = fieldList.appendAll(fields);
    if (!first) return;
    focusAddRow.current = true;
    setSelectedId(first);
  };

  // The phone has no inline row: the new field opens on its own screen.
  const addFieldOnPhone = () => {
    const id = addField("");
    setNewFieldId(id);
    setFieldScreenOpen(true);
  };

  const removeFields = (ids: string[]) => {
    fieldList.remove(ids);
    if (selectedId && ids.includes(selectedId)) setSelectedId(null);
  };

  // The table has its own Undo bar; the field screen offers it in the toast.
  const removeSelectedOnPhone = () => {
    if (!selectedField) return;
    const entry = { field: selectedField, index: selectedIndex };
    removeFields([selectedField.id]);
    setFieldScreenOpen(false);
    toast.info(
      translate("dataType", "toast.fieldDeleted", {
        name: selectedField.name.trim() || t("mobile.unnamed"),
      }),
      {
        action: { label: translate("dataType", "undo"), onClick: () => fieldList.restore([entry]) },
      },
    );
  };

  // Resolving a conflict, or taking over an inherited field, gives the type its own copy.
  const overrideField = (field: PrefilledField) => setSelectedId(fieldList.append(field));

  // Payload order: the backend's `fields.<index>` refers to this list, not to `fields`.
  const fieldsToSubmit = shownFields.filter((f) => f.name.trim());

  const localFieldErrors = (): Record<string, Record<string, string>> => {
    const errors: Record<string, Record<string, string>> = {};
    const seen = new Map<string, string>();
    const savedPatterns = new Map(
      (dataType?.fields ?? []).map((field) => [field.name, field.constraints?.pattern]),
    );

    for (const field of fieldsToSubmit) {
      const fieldName = field.name.trim();

      if (!isValidTypeScriptIdentifier(fieldName)) {
        errors[field.id] = { name: errorText("ERR_FIELD_NAME_INVALID_IDENTIFIER") };
        continue;
      }

      if (seen.has(fieldName)) {
        errors[field.id] = { name: errorText("ERR_FIELD_NAME_DUPLICATE") };
        continue;
      }
      seen.set(fieldName, field.id);

      if (findNewPatternIssue(field.constraints?.pattern, savedPatterns.get(fieldName))) {
        errors[field.id] = { constraints: translate("dataTypeFields", "pattern.rejected") };
      }
    }

    return errors;
  };

  const showSaveErrors = (e: unknown) => {
    const errors = apiFieldErrors(e);
    setDeclarationError(errors.declaration ?? errors.declarationStyle ?? "");
    const baseError = pickBasesError(e, errors);
    setBasesError(baseError);

    const rowErrors = nestedListErrors(errors, "fields");
    setFieldErrors(
      Object.fromEntries(
        Object.entries(rowErrors)
          .map(([index, messages]) => [fieldsToSubmit[Number(index)]?.id, messages] as const)
          .filter(([id]) => !!id),
      ),
    );

    const handled = !!errors.declarationStyle || !!baseError || Object.keys(rowErrors).length > 0;
    if (handled) return;
    if (errors.name) setNameError(errors.name);
    else toast.error(apiErrorMessage(e, "ERR_CLIENT_DATA_TYPE_SAVE_FAILED"));
  };

  const handleSubmit = async () => {
    const name = shownName;
    const description = shownDescription;
    if (!canSubmit) return;

    setNameError("");
    setBasesError("");
    setDeclarationError("");
    setFieldErrors({});

    const invalidFields = localFieldErrors();
    if (Object.keys(invalidFields).length > 0) {
      setFieldErrors(invalidFields);
      return;
    }

    if (!isValidTypeScriptIdentifier(name.trim())) {
      setNameError(errorText("ERR_DATA_TYPE_NAME_INVALID_IDENTIFIER"));
      return;
    }

    if (isReservedName(name) || vocabularyValues.has(name.trim().toLowerCase())) {
      setNameError(errorText("ERR_DATA_TYPE_NAME_RESERVED"));
      return;
    }

    if (!declaration) {
      setDeclarationError(errorText(missingStyleErrorCode("plugin-removed")));
      return;
    }

    const payload = {
      name: name.trim(),
      // An update keeps what it does not receive, so an emptied description is sent empty.
      description: isEdit ? description.trim() : description.trim() || undefined,
      declaration,
      baseTypeIds: shownBaseTypeIds,
      fields: fieldsToSubmit.map((f) => ({
        name: f.name.trim(),
        type: f.type,
        isRequired: f.isRequired,
        // The form holds every field's full state, so false clears a stored true.
        isNullable: f.isNullable === true,
        isArray: f.isArray,
        isPredefined: vocabularyValues.has(f.type.toLowerCase()) || undefined,
        typePlugin: pluginTypeOwners.get(f.type.toLowerCase()),
        description: f.description,
        // The form holds every field's full state, so no constraints means none: null clears them.
        constraints: f.constraints && Object.keys(f.constraints).length > 0 ? f.constraints : null,
        ...(f.enumId ? { enumId: f.enumId, enumValues: f.enumValues } : {}),
        ruleSetId: f.ruleSetId ?? null,
      })),
    };

    try {
      if (isEdit) {
        await updateDataType.mutateAsync({ id: dataType.id, data: payload });
      } else {
        const created = await createDataType.mutateAsync(payload);
        onCreated?.(created);
      }
      toast.success(
        translate("dataType", isEdit ? "toast.saved" : "toast.created", { name: payload.name }),
      );
      onClose();
    } catch (e) {
      showSaveErrors(e);
    }
  };

  const namedFieldCount = shownFields.filter((f) => f.name.trim()).length;
  // A new type needs a name and at least one field, its own or inherited; an edit only a name.
  const missingName = !shownName.trim();
  const missingFields = !isEdit && namedFieldCount + inheritedCount === 0;
  const canSubmit = !missingName && !missingFields;
  const createHint = isEdit
    ? ""
    : missingName && missingFields
      ? t("footer.needsBoth")
      : missingName
        ? t("footer.needsName")
        : missingFields
          ? t("footer.needsField")
          : "";
  const typeTitle = shownName.trim() || t("title.new");
  const basesLabel =
    baseNames.length === 0
      ? ""
      : baseNames.length <= 2
        ? t("basedOn.names", { names: baseNames.join(", ") })
        : t("basedOn.count", { count: baseNames.length });
  const countLabel =
    inheritedCount > 0
      ? t("footer.withInherited", { count: namedFieldCount, inherited: inheritedCount })
      : t("fields", { count: namedFieldCount });
  const submitLabel = isSubmitting
    ? isEdit
      ? t("saving")
      : t("creating")
    : isEdit
      ? t("saveChanges")
      : t("createType");
  const styleErrorText =
    declarationError ||
    (styleState.kind === "missing" ? errorText(missingStyleErrorCode(styleState.reason)) : "");

  // A backdrop click closes only an untouched dialog: one stray click must not end an edit.
  const hasEdits = hasFormChanges(startRef.current as FormValues, {
    name,
    description,
    declaration: picked,
    fields: formFields,
  });
  const currentStyle = declaration && {
    style: declaration.style,
    pluginId: declaration.kind === "plugin" ? declaration.pluginId : undefined,
  };
  const fieldTypePlugins = shownFields.flatMap(
    (f) => pluginTypeOwners.get(f.type.toLowerCase()) ?? [],
  );

  const inheritedSlot = (
    <InheritedFields
      view={inheritance}
      typeName={typeTitle}
      ruleSets={ruleSetLookup}
      buildTypeHref={buildTypeHref}
      onOverride={overrideField}
      typeOptions={typeOptions}
    />
  );

  const basics = (
    <>
      <div className={styles.nameField}>
        <Textbox.Root label={t("basics.name")} errorText={nameError}>
          <Textbox.InputWrapper
            className="input-secondary"
            hasError={!!nameError}>
            <Textbox.Input
              placeholder={t("namePlaceholder")}
              value={shownName}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={!!nameError}
              autoFocus={viewport !== "mobile"}
            />
          </Textbox.InputWrapper>
          <Textbox.Counter limit={LIMITS.name} />
        </Textbox.Root>
      </div>

      <div className={styles.descriptionField}>
        <Textbox.Root label={t("basics.description")} isOptionalLabel>
          <AssistantFieldButton fieldId="data-type.description" label={t("assistant.button")} />
          <Textbox.TextArea
            rows={1}
            className={`input-secondary ${styles.descriptionInput}`}
            placeholder={t("descriptionPlaceholder")}
            value={shownDescription}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Textbox.Counter limit={LIMITS.description} />
        </Textbox.Root>
      </div>

      <div className={styles.basesField}>
        <span className={styles.fieldLabel}>{t("basedOn.label")}</span>
        <BasedOnPicker
          dataTypeId={dataType?.id}
          value={shownBaseTypeIds}
          dataTypes={projectDataTypes}
          onChange={changeBases}
          buildTypeHref={buildTypeHref}
        />
        {basesError && <p className={styles.errorMessage}>{basesError}</p>}
      </div>
    </>
  );

  // The inline suggestions give way to the full list while the empty state shows it.
  const styleRow = (
    <div className={styles.styleRow}>
      <DeclarationStylePicker
        value={declaration}
        orphanedStyle={styleState.kind === "missing" ? storedStyle : undefined}
        contributed={contributedStyles}
        errorText={styleErrorText}
        maxVisible={viewport === "desktop" ? 5 : 4}
        highlightPluginId={recentPluginId}
        pluginsHref={validationPluginsHref}
        onChange={setPicked}
      />
    </div>
  );

  const emptyFields = (
    <EmptyFields
      dataTypes={projectDataTypes}
      dataTypeId={dataType?.id}
      baseTypeIds={shownBaseTypeIds}
      inheritedCount={inheritedCount}
      typeOptions={typeOptions}
      isEnum={isEnum}
      onAddField={addFirstField}
      onAddFields={addFieldsFromEmpty}
      onAddBase={(id) => changeBases([...shownBaseTypeIds, id])}
    />
  );

  const showFieldByName = (name: string) => {
    const field = shownFields.find((candidate) => candidate.name.trim() === name);
    if (!field) return;
    setPanelTab("field");
    if (viewport === "mobile") openFieldScreen(field.id);
    else selectField(field.id);
  };

  const constraintNotice = (flat: boolean) => (
    <>
      <ConstraintNotice
        flat={flat}
        issues={constraintIssues}
        styleLabel={styleLabel}
        pluginsHref={validationPluginsHref}
        plugin={stylePlugin}
        onShowField={showFieldByName}
      />
      <DeclarationNotice flat={flat} notices={declarationNotices} styleLabel={styleLabel} onShowField={showFieldByName} />
    </>
  );

  const recommendationsPanel = (
    <PluginRecommendations
      projectId={projectId}
      currentStyle={currentStyle}
      fieldTypePlugins={fieldTypePlugins}
      onInstalled={setRecentPluginId}
    />
  );

  const hintId = useId();

  const deleteTypeButton = isEdit && (
    <button
      type="button"
      className={viewport === "mobile" ? "danger-outline-button small-button" : styles.deleteButton}
      onClick={() => setConfirm("delete")}
      title={t("deleteDataType")}>
      {viewport !== "mobile" && <Trash2 size={14} />}
      {t("deleteType")}
    </button>
  );

  const panel = (variant: "side" | "bottom" | "screen") => (
    <FieldPanel
      variant={variant}
      tab={panelTab}
      onTabChange={setPanelTab}
      field={selectedField}
      index={Math.max(selectedIndex, 0)}
      total={shownFields.length}
      onPrev={() => stepField(-1)}
      onNext={() => stepField(1)}
      onUpdate={(patch: Partial<Field>) => selectedField && updateField(selectedField.id, patch)}
      typeOptions={typeOptions}
      applicableConstraints={
        selectedField
          ? findApplicableConstraints(
              selectedField.type,
              selectedField.isArray,
              declarationContributors,
            )
          : []
      }
      applicableFormats={selectedField ? findApplicableFormats(selectedField.type, declarationContributors) : undefined}
      constraintIssues={
        selectedField ? (constraintIssues.get(selectedField.name.trim()) ?? []) : []
      }
      errors={selectedField ? fieldErrors[selectedField.id] : undefined}
      isEnum={isEnum}
      onClose={variant === "bottom" ? () => setPanelOpen(false) : undefined}
      preview={{
        name: shownName,
        declarationStyle: declaration?.style ?? storedStyle,
        state: styleState,
        contributors: declarationContributors,
        fields: previewFields,
        copied,
        onCopy: handleCopy,
      }}
      ruleSets={{
        sets: ruleSets,
        buildHref: buildSetHref,
        onCreate: (input) => createRuleSet.mutateAsync(input),
      }}
    />
  );

  const wideLayout = (
    <>
      <Modal.Header className={styles.topBar}>
        <h2 className={styles.typeName} title={typeTitle}>
          {typeTitle}
        </h2>
        {basesLabel && (
          <span className={styles.basedOnTag} title={baseNames.join(", ")}>
            {basesLabel}
          </span>
        )}
        <span className={styles.spacer} />
        <Modal.Close label={t("closeDialog")} />
      </Modal.Header>

      <fieldset className={styles.liveFieldset}>
        <div className={styles.basics}>{basics}</div>
        {styleRow}
      </fieldset>
      {!showEmpty && constraintNotice(true)}

      <div className={styles.body}>
        <div className={styles.main} ref={mainRef}>
          <fieldset className={styles.liveFieldset}>
            {showEmpty ? (
              <>
                {shownBaseTypeIds.length > 0 && (
                  <div className={styles.inheritedFrame}>{inheritedSlot}</div>
                )}
                {emptyFields}
                {viewport !== "desktop" && (
                  <div className={styles.stackedRecommendations}>{recommendationsPanel}</div>
                )}
              </>
            ) : (
              <>
                <FieldTable
                  fields={shownFields}
                  typeOptions={typeOptions}
                  errorsByFieldId={fieldErrors}
                  ruleSets={ruleSetLookup}
                  selectedFieldId={selectedField?.id ?? null}
                  onSelect={selectField}
                  onAdd={addField}
                  onUpdate={updateField}
                  onRemove={removeFields}
                  onRestore={fieldList.restore}
                  onMove={fieldList.move}
                  inheritedSlot={inheritedSlot}
                  newFieldId={newFieldId}
                  isEnum={isEnum}
                  inheritedCount={inheritedCount}
                  issueCountByName={issueCountByName}
                />
              </>
            )}
          </fieldset>
        </div>
        {showEmpty && viewport === "desktop" && (
          <aside className={`${styles.panel} ${styles.recommendationsPanel}`}>
            {recommendationsPanel}
          </aside>
        )}
        {!showEmpty && (viewport === "desktop" || (isPanelOpen && selectedField)) && (
          <div className={styles.panel}>{panel(viewport === "desktop" ? "side" : "bottom")}</div>
        )}
      </div>

      <Modal.Footer className={styles.footer}>
        {deleteTypeButton}
        {createHint ? (
          <span id={hintId} className={styles.createHint}>
            {createHint}
          </span>
        ) : (
          <span className={styles.fieldCount}>{countLabel}</span>
        )}
        <span className={styles.spacer} />
        <button
          type="button"
          className="secondary-button medium-button"
          onClick={onClose}>
          {t("close")}
        </button>
        <button
          type="button"
          className="cta-button medium-button"
          onClick={handleSubmit}
          aria-describedby={createHint ? hintId : undefined}
          disabled={!canSubmit || isSubmitting}>
          {submitLabel}
        </button>
      </Modal.Footer>
    </>
  );

  const fieldScreen = (
    <>
      <Modal.Bar>
        <Modal.BarButton label={typeTitle} onClick={() => setFieldScreenOpen(false)}>
          <ChevronLeft size={16} />
          {typeTitle}
        </Modal.BarButton>
        <Modal.BarTitle>{selectedField?.name.trim() || t("mobile.unnamed")}</Modal.BarTitle>
        <Modal.BarButton label={t("mobile.previous")} disabled={selectedIndex <= 0} onClick={() => stepField(-1)}>
          <ChevronUp size={16} />
        </Modal.BarButton>
        <Modal.BarButton label={t("mobile.next")} disabled={selectedIndex >= shownFields.length - 1} onClick={() => stepField(1)}>
          <ChevronDown size={16} />
        </Modal.BarButton>
      </Modal.Bar>
      <div className={styles.screenBody}>{panel("screen")}</div>
      <Modal.Footer>
        <button type="button" className="danger-outline-button small-button" onClick={removeSelectedOnPhone}>
          {t("mobile.deleteField")}
        </button>
        <button
          type="button"
          className="cta-button medium-button"
          onClick={() => setFieldScreenOpen(false)}>
          {t("mobile.done")}
        </button>
      </Modal.Footer>
    </>
  );

  const typeScreen = (
    <>
      <Modal.Bar>
        <Modal.BarButton label={t("closeDialog")} onClick={onClose}>
          <X size={20} />
        </Modal.BarButton>
        <Modal.BarTitle subtitle={basesLabel || undefined}>{typeTitle}</Modal.BarTitle>
        <button
          type="button"
          className="cta-button small-button"
          onClick={handleSubmit}
          aria-describedby={createHint ? hintId : undefined}
          disabled={!canSubmit || isSubmitting}>
          {isSubmitting ? submitLabel : isEdit ? t("save") : t("mobile.create")}
        </button>
      </Modal.Bar>
      <div className={styles.mobileBody}>
        <fieldset className={styles.liveFieldset}>
          <MobileFields>
            <MobileFields.Details
              description={shownDescription}
              styleLabel={styleLabel}
              baseCount={shownBaseTypeIds.length}>
              {basics}
              {styleRow}
            </MobileFields.Details>
            {showEmpty ? (
              <>
                {shownBaseTypeIds.length > 0 && (
                  <div className={styles.mobileInherited}>{inheritedSlot}</div>
                )}
                {emptyFields}
                <div className={styles.stackedRecommendations}>{recommendationsPanel}</div>
              </>
            ) : (
              <>
                {constraintNotice(false)}
                <p className={styles.mobileFieldsTitle}>
                  {isEnum ? t("values.title") : t("fields.title")}
                  <span className={styles.mobileFieldsCount}>
                    {inheritedCount > 0
                      ? t("mobile.count", { count: namedFieldCount, inherited: inheritedCount })
                      : namedFieldCount}
                  </span>
                </p>
                {shownBaseTypeIds.length > 0 && (
                  <div className={styles.mobileInherited}>{inheritedSlot}</div>
                )}
                <MobileFields.Cards
                  fields={shownFields}
                  typeOptions={typeOptions}
                  selectedFieldId={selectedField?.id ?? null}
                  errorsByFieldId={fieldErrors}
                  ruleSets={ruleSetLookup}
                  onOpen={openFieldScreen}
                  onAdd={addFieldOnPhone}
                  isEnum={isEnum}
                />
              </>
            )}
            {deleteTypeButton}
          </MobileFields>
        </fieldset>
      </div>
      {createHint && (
        <Modal.Footer>
          <span id={hintId} className={styles.createHint}>
            {createHint}
          </span>
        </Modal.Footer>
      )}
    </>
  );

  const content =
    viewport !== "mobile"
      ? wideLayout
      : isFieldScreenOpen && selectedField
        ? fieldScreen
        : typeScreen;

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content
        variant="entity"
        className={styles.modal}
        fullscreenBelow
        width="1440px"
        dismissOnBackdrop={!hasEdits}
        label={typeTitle}>
        <div
          className={styles.frame}
          data-viewport={viewport}>
          {confirm === "delete" && dataType && (
            <DeleteDataTypeDialog
              projectId={projectId}
              dataType={dataType}
              onClose={() => setConfirm(null)}
              onDeleted={onClose}
            />
          )}
          {content}
        </div>
      </Modal.Content>
    </Modal>
  );
}
