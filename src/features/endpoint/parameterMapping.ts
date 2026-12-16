import {
  ParameterLocation,
  parameterLocationFields,
} from "@genara-io/sdk-spec";
import type { EndpointParameterDataTypeIds } from "./types";

//TODO: look into this
export const toParameterDataTypeFields = (
  byLocation: Partial<Record<ParameterLocation, string>>,
): EndpointParameterDataTypeIds => {
  const result: EndpointParameterDataTypeIds = {};
  for (const location of Object.values(ParameterLocation)) {
    const dataTypeId = byLocation[location];
    if (dataTypeId) result[parameterLocationFields[location]] = dataTypeId;
  }
  return result;
};

// Every location, null where none is set: an update has to say "removed", leaving a field out keeps it.
export const buildParameterDataTypeUpdate = (
  byLocation: Partial<Record<ParameterLocation, string>>,
): Record<keyof EndpointParameterDataTypeIds, string | null> => {
  const result = {} as Record<keyof EndpointParameterDataTypeIds, string | null>;
  for (const location of Object.values(ParameterLocation)) {
    result[parameterLocationFields[location]] = byLocation[location] || null;
  }
  return result;
};

export const toParameterDataTypeByLocation = (
  fields: Partial<Record<keyof EndpointParameterDataTypeIds, string | null>>,
): Partial<Record<ParameterLocation, string>> => {
  const result: Partial<Record<ParameterLocation, string>> = {};
  for (const location of Object.values(ParameterLocation)) {
    const dataTypeId = fields[parameterLocationFields[location]];
    if (dataTypeId) result[location] = dataTypeId;
  }
  return result;
};
