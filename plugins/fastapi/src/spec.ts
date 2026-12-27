import type { PluginContext } from '@genara-io/plugin-sdk';
import type { EnumDefinition, FieldConstraints } from '@genara-io/plugin-sdk/declaration';

// The slice of the specification this plugin reads. Narrow on purpose: the SDK test harness hands
// plugins a plain object, and every field below is optional in some spec version.

export type SpecDataType = {
  name: string;
  isPredefined?: boolean;
  declarationStyle?: string;
  declarationStylePlugin?: string;
};

export type SpecField = {
  name: string;
  parentDataTypeId: string;
  dataTypeId: string;
  isRequired: boolean;
  isNullable?: boolean;
  isArray?: boolean;
  constraints?: FieldConstraints;
  enumId?: string;
  enumValues?: (string | number)[];
  inheritedFrom?: string;
};

export type SpecEndpoint = {
  name: string;
  method: string;
  path: string;
  serviceId: string;
  description?: string;
  bodyDatatypeId?: string;
  queryParamDatatypeId?: string;
  pathParamDatatypeId?: string;
  headerDatatypeId?: string;
  formDatatypeId?: string;
};

export type SpecService = { name: string; description?: string };

export type Spec = {
  services: Record<string, SpecService>;
  dataTypes: Record<string, SpecDataType>;
  fields: Record<string, SpecField>;
  enums: Record<string, EnumDefinition>;
  endpoints: Record<string, SpecEndpoint>;
  endpointResponseDataTypeAssociations: Record<
    string,
    { endpointId: string; dataTypeId: string; httpStatusCode?: number; isArray?: boolean }
  >;
  variables: Record<string, { name: string; description?: string; kind?: string; value?: string }>;
  variableServiceAssociations: Record<
    string,
    { serviceId: string; variableId: string; overrideValue?: string }
  >;
};

export const readSpec = (ctx: PluginContext): Spec => {
  const raw = ctx.specData as unknown as Partial<Spec>;
  return {
    services: raw.services ?? {},
    dataTypes: raw.dataTypes ?? {},
    fields: raw.fields ?? {},
    enums: raw.enums ?? {},
    endpoints: raw.endpoints ?? {},
    endpointResponseDataTypeAssociations: raw.endpointResponseDataTypeAssociations ?? {},
    variables: raw.variables ?? {},
    variableServiceAssociations: raw.variableServiceAssociations ?? {},
  };
};
