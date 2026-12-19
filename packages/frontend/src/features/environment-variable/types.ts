export type {
  CreateEnvironmentVariableRequest,
  UpdateEnvironmentVariableRequest,
  ImportEnvironmentVariablesRequest,
} from "@core/schemas/environment-variable";

export type EnvironmentVariableValueKind = "plaintext" | "secret" | "file";

/** A secret and a file carry no value in Genara: the deployment supplies it. */
export const hasNoValue = (variable: { kind: EnvironmentVariableValueKind }): boolean =>
  variable.kind === "secret" || variable.kind === "file";

export type EnvironmentVariable = {
  id: string;
  key: string;
  // null = no project default, "" = a deliberately empty one.
  value: string | null;
  kind: EnvironmentVariableValueKind;
  // A file variable only.
  fileName?: string;
  masked: boolean;
  appliesToFutureServices: boolean;
  serviceIds: string[];
  overrides: Record<string, string>;
  createdAt: string;
  updatedAt: string;
};

export type EnvironmentVariableDraft = Omit<
  EnvironmentVariable,
  "id" | "createdAt" | "updatedAt"
>;

export type ImportEnvironmentVariablesResult = {
  created: number;
  updated: number;
  variables: EnvironmentVariable[];
};
