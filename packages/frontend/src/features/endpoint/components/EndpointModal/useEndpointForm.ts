import { useState } from "react";
import { useModalDraft } from "@/components/ui";
import { ParameterLocation } from "@genara-io/model";
import {
  PARAMETER_LOCATIONS,
  gluedPathParams,
  isParameterLocationAllowed,
  parameterHintForMethod,
  parsePathParams,
  toPascalCase,
} from "./endpointParameters";
import { useServices } from "@/features/service";
import { useDataTypes, type PrefilledField } from "@/features/data-type";
import { usePredefinedTypes } from "@/features/predefined-data-type";
import { useEndpointMutations } from "../../hooks";
import { toast } from "@/store/toastStore";
import { apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { nestedListErrors, zodIssueText } from "@/utils/validation";
import { endpointPathSchema, responseDataTypeSchema } from "@core/schemas/endpoint";
import {
  buildParameterDataTypeUpdate,
  toParameterDataTypeByLocation,
  toParameterDataTypeFields,
} from "../../parameterMapping";
import type { EndpointResponse } from "../../types";
import type { ResponseDataType } from "@core/schemas/endpoint";
import { translate } from "@/i18n";

const DEFAULT_STATUS_CODE = 200;

// The keys some section of the modal actually puts on screen; anything else needs a toast.
const RENDERED_FIELDS = new Set(["name", "path", "description"]);
import { type HttpMethod } from "@core/utils/constants";

type DataTypeTarget = { location: ParameterLocation } | { httpStatusCode: number };

interface DataTypeModalState {
  name?: string;
  fields?: PrefilledField[];
  assignTo?: DataTypeTarget;
}

interface Params {
  projectId: string;
  endpoint?: EndpointResponse;
  initialServiceId: string;
  onClose: () => void;
  onCreated?: (endpoint: EndpointResponse) => void;
}

// Seeded from the legacy single-type responseBody, so an old endpoint keeps its response.
function initialResponseDataTypes(endpoint: EndpointResponse | undefined): ResponseDataType[] {
  if (endpoint?.responseDataTypes?.length) return endpoint.responseDataTypes;
  return endpoint?.responseBody?.dataTypeId
    ? [{ dataTypeId: endpoint.responseBody.dataTypeId, httpStatusCode: DEFAULT_STATUS_CODE }]
    : [];
}

export function useEndpointForm({ projectId, endpoint, initialServiceId, onClose, onCreated }: Params) {
  const isEdit = !!endpoint;
  const { data: services = [] } = useServices(projectId);
  const { data: dataTypes = [] } = useDataTypes(projectId);
  const {
    create: createEndpoint,
    update: updateEndpoint,
    remove: deleteEndpoint,
  } = useEndpointMutations(projectId);
  const { fieldTypeOptions } = usePredefinedTypes();
  const isSubmitting =
    createEndpoint.isPending || updateEndpoint.isPending || deleteEndpoint.isPending;

  const draft = useModalDraft(`endpoint:${projectId}:${endpoint?.id ?? `new:${initialServiceId}`}`);
  const discard = () => {
    draft.discard();
    onClose();
  };
  const [name, setName] = draft.field("name", endpoint?.name ?? "");
  const [description, setDescription] = draft.field("description", endpoint?.description ?? "");
  const [method, setMethod] = draft.field<string>("method", endpoint?.method ?? "GET");
  // No connection reaches an endpoint that denies all: nobody may call it, whatever the graph says.
  const [denyAll, setDenyAll] = draft.field("denyAll", endpoint?.denyAll ?? false);
  const [path, setPath] = draft.field("path", endpoint?.path ?? "");
  const [serviceId, setServiceId] = draft.field(
    "serviceId",
    endpoint?.serviceId ?? initialServiceId,
  );
  const [parameterDataTypeIds, setParameterDataTypeIds] = draft.field<
    Partial<Record<ParameterLocation, string>>
  >("parameterDataTypeIds", endpoint ? toParameterDataTypeByLocation(endpoint) : {});
  const [responseDataTypes, setResponseDataTypes] = draft.field<ResponseDataType[]>(
    "responses",
    () => initialResponseDataTypes(endpoint),
  );
  const [pathParamTypes, setPathParamTypes] = draft.field<Record<string, string>>(
    "pathParamTypes",
    {},
  );
  const [dataTypeModal, setDataTypeModal] = useState<DataTypeModalState | null>(null);
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // Keyed by status code: it is unique per response and stays stable while the type is still empty.
  const [responseErrors, setResponseErrors] = useState<Record<number, string>>({});

  const setParameterDataType = (location: ParameterLocation, dataTypeId: string) => {
    setParameterDataTypeIds((prev) => {
      const next = { ...prev };
      if (dataTypeId) {
        next[location] = dataTypeId;
      } else {
        delete next[location];
      }
      return next;
    });
  };

  const handleMethodChange = (nextMethod: string) => {
    setMethod(nextMethod);
    setParameterDataTypeIds((prev) => {
      const next = { ...prev };
      for (const location of PARAMETER_LOCATIONS) {
        if (!isParameterLocationAllowed(nextMethod, location)) delete next[location];
      }
      return next;
    });
  };

  const addResponse = (httpStatusCode: number) => {
    if (responseDataTypes.some((entry) => entry.httpStatusCode === httpStatusCode)) return;
    setResponseDataTypes((prev) =>
      [...prev, { dataTypeId: "", httpStatusCode }].sort(
        (a, b) => a.httpStatusCode - b.httpStatusCode,
      ),
    );
    toast.success(translate("endpoint", "toast.responseAdded", { code: httpStatusCode }), {
      action: { label: translate("endpoint", "undo"), onClick: () => removeResponse(httpStatusCode) },
    });
  };

  const removeResponse = (httpStatusCode: number) => {
    setResponseDataTypes((prev) => prev.filter((entry) => entry.httpStatusCode !== httpStatusCode));
    setResponseErrors((prev) => {
      if (!prev[httpStatusCode]) return prev;
      const { [httpStatusCode]: _cleared, ...rest } = prev;
      return rest;
    });
  };

  const setResponseDataTypeId = (
    httpStatusCode: number,
    dataTypeId: string,
    isPredefinedDataType = false,
    isArray?: boolean,
  ) => {
    setResponseDataTypes((prev) =>
      prev.map((entry) =>
        entry.httpStatusCode === httpStatusCode
          ? {
              ...entry,
              dataTypeId,
              isPredefinedDataType: isPredefinedDataType || undefined,
              ...(isArray === undefined ? {} : { isArray: isArray || undefined }),
            }
          : entry,
      ),
    );
    setResponseErrors((prev) => {
      if (!prev[httpStatusCode]) return prev;
      const { [httpStatusCode]: _cleared, ...rest } = prev;
      return rest;
    });
  };

  const takenStatusCodes = new Set(responseDataTypes.map((entry) => entry.httpStatusCode));

  const canSubmit = !!(name.trim() && path.trim() && (isEdit || serviceId));

  const pathParams = parsePathParams(path);
  const pathLinkedType = dataTypes.find(
    (dt) => dt.id === parameterDataTypeIds[ParameterLocation.Path],
  );

  const openCreateTypeFromPath = () =>
    setDataTypeModal({
      name: `${toPascalCase(name) || "Endpoint"}PathParams`,
      fields: pathParams.map((paramName) => ({
        name: paramName,
        type: pathParamTypes[paramName] ?? "string",
        isRequired: true,
        isArray: false,
      })),
      assignTo: { location: ParameterLocation.Path },
    });

  const openCreateTypeForParameter = (location: ParameterLocation) =>
    setDataTypeModal({ assignTo: { location } });

  const openCreateTypeForResponse = (httpStatusCode: number) =>
    setDataTypeModal({ assignTo: { httpStatusCode } });

  const assignCreatedDataType = (dataTypeId: string) => {
    const target = dataTypeModal?.assignTo;
    if (!target) return;
    if ("location" in target) setParameterDataType(target.location, dataTypeId);
    else setResponseDataTypeId(target.httpStatusCode, dataTypeId);
  };

  // Otherwise the endpoint form is a dead end for a project without services.
  const openCreateService = () => setServiceModalOpen(true);

  const assignCreatedService = (createdServiceId: string) => setServiceId(createdServiceId);

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setFieldErrors({});
    setResponseErrors({});

    const pathCheck = endpointPathSchema.safeParse(path);
    if (!pathCheck.success) {
      const issue = pathCheck.error.issues[0];
      setFieldErrors({ path: zodIssueText(issue, "ERR_ENDPOINT_PATH_REQUIRED") });
      return;
    }

    const badResponses: Record<number, string> = {};
    for (const entry of responseDataTypes) {
      const check = responseDataTypeSchema.safeParse(entry);
      if (!check.success) {
        badResponses[entry.httpStatusCode] = zodIssueText(
          check.error.issues[0],
          "ERR_CLIENT_RESPONSE_TYPE_REQUIRED",
        );
      }
    }
    if (Object.keys(badResponses).length > 0) {
      setResponseErrors(badResponses);
      return;
    }

    const data = { name: name.trim(), method: method as HttpMethod, path: path.trim() };
    // Read rows carry the old association id and joined dataType; the server takes only these three.
    const responses = responseDataTypes.map(({ dataTypeId, httpStatusCode, isArray, isPredefinedDataType }) => ({
      dataTypeId,
      httpStatusCode,
      ...(isArray ? { isArray } : {}),
      ...(isPredefinedDataType ? { isPredefinedDataType } : {}),
    }));
    try {
      if (isEdit) {
        // A PATCH keeps what it does not receive: an emptied description, parameter type or response list is sent empty.
        await updateEndpoint.mutateAsync({
          serviceId: endpoint.serviceId,
          id: endpoint.id,
          data: {
            ...data,
            description: description.trim(),
            denyAll,
            ...buildParameterDataTypeUpdate(parameterDataTypeIds),
            responseDataTypes: responses,
          },
        });
      } else {
        const created = await createEndpoint.mutateAsync({
          serviceId,
          data: {
            ...data,
            description: description.trim() || undefined,
            ...(denyAll ? { denyAll } : {}),
            ...toParameterDataTypeFields(parameterDataTypeIds),
            responseDataTypes: responses.length > 0 ? responses : undefined,
          },
        });
        onCreated?.(created);
      }
      toast.success(translate("endpoint", isEdit ? "toast.saved" : "toast.created", { name: data.name }), {
        detail: `${data.method} ${data.path}`,
      });
      discard();
    } catch (e) {
      const errors = apiFieldErrors(e);
      setFieldErrors(errors);

      const rows = nestedListErrors(errors, "responseDataTypes");
      setResponseErrors(
        Object.fromEntries(
          Object.entries(rows)
            .map(
              ([index, messages]) =>
                [
                  responseDataTypes[Number(index)]?.httpStatusCode,
                  Object.values(messages)[0],
                ] as const,
            )
            .filter(([code, message]) => code !== undefined && !!message),
        ) as Record<number, string>,
      );

      // Otherwise an error no section renders leaves the submit silently doing nothing.
      const shown = Object.keys(errors).some(
        (key) => RENDERED_FIELDS.has(key) || key.startsWith("responseDataTypes."),
      );
      if (!shown) toast.error(apiErrorMessage(e, "ERR_CLIENT_ENDPOINT_SAVE_FAILED"));
    }
  };

  return {
    discard,
    isEdit,
    isSubmitting,
    canSubmit,
    services,
    dataTypes,
    fieldTypeOptions,
    fieldErrors,
    responseErrors,
    name,
    setName,
    description,
    setDescription,
    denyAll,
    setDenyAll,
    method,
    handleMethodChange,
    path,
    setPath,
    serviceId,
    setServiceId,
    parameterDataTypeIds,
    setParameterDataType,
    parameterHint: parameterHintForMethod(method),
    gluedParams: gluedPathParams(path),
    pathParams,
    pathParamTypes,
    setPathParamTypes,
    pathLinkedTypeName: pathLinkedType?.name,
    openCreateTypeFromPath,
    openCreateTypeForParameter,
    openCreateTypeForResponse,
    assignCreatedDataType,
    responseDataTypes,
    takenStatusCodes,
    addResponse,
    removeResponse,
    setResponseDataTypeId,
    dataTypeModal,
    setDataTypeModal,
    serviceModalOpen,
    setServiceModalOpen,
    openCreateService,
    assignCreatedService,
    handleSubmit,
  };
}
