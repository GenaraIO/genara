import { modelAxios } from "@/api/client";
import type { ModelConnectionInput, ModelConnectionResponse } from "./types";

const CONNECTION_PATH = "/connection";

export const getModelConnection = async (): Promise<ModelConnectionResponse> => {
  const { data } = await modelAxios.get<ModelConnectionResponse>(CONNECTION_PATH);
  return data;
};

export const saveModelConnection = async (input: ModelConnectionInput): Promise<ModelConnectionResponse> => {
  const { data } = await modelAxios.put<ModelConnectionResponse>(CONNECTION_PATH, input);
  return data;
};

export const removeModelConnection = async (): Promise<void> => {
  await modelAxios.delete(CONNECTION_PATH);
};
