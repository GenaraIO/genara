import { referenceAxios } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import type { PredefinedDataType } from "./types";

export const getPredefinedDataTypes = async (): Promise<PredefinedDataType[]> => {
  const { data } = await referenceAxios.get<PredefinedDataType[]>(
    API_ENDPOINTS.PREDEFINED_DATA_TYPES.LIST,
  );
  return Array.isArray(data) ? data : [];
};
