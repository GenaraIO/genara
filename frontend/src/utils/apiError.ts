import axios from "axios";
import type { ZodError } from "zod";
import { zodFieldErrors, zodIssueText } from "./validation";
import { isResponseValidationError } from "@/api/parseResponse";
import { isSaveNotAppliedError } from "@/api/checkSaved";
import {
  errorText,
  resolveErrorText,
  hasErrorText,
  FALLBACK_ERROR_CODE,
  FALLBACK_FIELD_ERROR_CODE,
  type ErrorCode,
} from "@/i18n";

export type ValidationDetail = {
  field: string;
  code?: string;
  params?: Record<string, unknown>;
};

// RFC 9457 from every backend: the machine code is always under `code`, never `message` (auth-service#44).
export type ApiErrorData = {
  statusCode?: number;
  error?: string;
  code?: string;
  params?: Record<string, unknown>;
  details?: ValidationDetail[];
};

const STATUS_CODES: Record<number, ErrorCode> = {
  400: "ERR_BAD_REQUEST",
  401: "ERR_UNAUTHORIZED",
  403: "ERR_FORBIDDEN",
  404: "ERR_NOT_FOUND",
  408: "ERR_REQUEST_TIMEOUT",
  409: "ERR_CONFLICT",
  413: "ERR_PAYLOAD_TOO_LARGE",
  415: "ERR_UNSUPPORTED_MEDIA_TYPE",
  422: "ERR_UNPROCESSABLE_ENTITY",
  429: "ERR_TOO_MANY_REQUESTS",
  500: "ERR_INTERNAL",
  501: "ERR_NOT_IMPLEMENTED",
  502: "ERR_BAD_GATEWAY",
  503: "ERR_SERVICE_UNAVAILABLE",
  504: "ERR_GATEWAY_TIMEOUT",
};

// Their wording ("please sign in again") beats any caller-supplied context.
const STATUS_WINS = new Set([401, 403, 429]);

const TRANSPORT_CODES: Record<string, ErrorCode> = {
  ERR_NETWORK: "ERR_CLIENT_NETWORK",
  ERR_BAD_RESPONSE: "ERR_CLIENT_NETWORK",
  ECONNABORTED: "ERR_CLIENT_TIMEOUT",
  ECONNREFUSED: "ERR_CLIENT_NETWORK",
  ECONNRESET: "ERR_CLIENT_NETWORK",
  ETIMEDOUT: "ERR_CLIENT_TIMEOUT",
  ERR_CANCELED: "ERR_CLIENT_CANCELED",
};

const isCode = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Z][A-Z0-9_]*$/.test(value);

const devLog = (detail: unknown) => {
  if (process.env.NODE_ENV !== "production") console.warn("[api] technical error:", detail);
};

const asZodError = (e: unknown): ZodError | null =>
  e && typeof e === "object" && Array.isArray((e as { issues?: unknown }).issues)
    ? (e as ZodError)
    : null;

const asErrorData = (data: unknown): ApiErrorData =>
  data && typeof data === "object" && !Array.isArray(data) ? (data as ApiErrorData) : {};

/** Extracts the ERR_* code from an error body; prose (an internal reason) is deliberately ignored. */
export const errorCodeFromBody = (data: unknown): string | undefined => {
  const body = asErrorData(data);
  return isCode(body.code) ? body.code : undefined;
};

const statusFallbackCode = (status: number): ErrorCode =>
  STATUS_CODES[status] ?? (status >= 500 ? "ERR_INTERNAL" : "ERR_UNKNOWN");

const transportMessage = (code?: string): string => {
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    return errorText("ERR_CLIENT_OFFLINE");
  return errorText((code ? TRANSPORT_CODES[code] : undefined) ?? "ERR_CLIENT_NETWORK");
};

export const apiErrorMessageFromBody = (data: unknown, fallbackCode?: ErrorCode): string => {
  const body = asErrorData(data);
  const code = errorCodeFromBody(body);
  if (code && hasErrorText(code)) return resolveErrorText(code, body.params);
  if (code) devLog(code);
  if (fallbackCode) return errorText(fallbackCode);
  return errorText(body.statusCode ? statusFallbackCode(body.statusCode) : FALLBACK_ERROR_CODE);
};

/** The ERR_* code behind an error, for callers that branch on it (never for display). */
export const apiErrorCode = (e: unknown): string | undefined => {
  if (isResponseValidationError(e) || isSaveNotAppliedError(e)) return e.code;
  if (!axios.isAxiosError<ApiErrorData>(e)) return undefined;
  if (!e.response) return TRANSPORT_CODES[e.code ?? ""] ?? "ERR_CLIENT_NETWORK";
  return errorCodeFromBody(e.response.data) ?? statusFallbackCode(e.response.status);
};

/** The `params` a service attached to its code — data for the caller, never wording. */
export const apiErrorParams = (e: unknown): Record<string, unknown> | undefined => {
  if (!axios.isAxiosError<ApiErrorData>(e) || !e.response) return undefined;
  const params = asErrorData(e.response.data).params;
  return params && typeof params === "object" ? params : undefined;
};

export const apiErrorStatus = (e: unknown): number | undefined =>
  axios.isAxiosError(e) ? e.response?.status : undefined;

/** `fallbackCode` is the caller's context for an error the catalog cannot name — a code, never wording. */
export const apiErrorMessage = (e: unknown, fallbackCode?: ErrorCode): string => {
  // Its own text, not the caller's "could not be saved": part of the change did land.
  if (isSaveNotAppliedError(e)) return errorText(e.code);
  if (isResponseValidationError(e)) {
    devLog(e.message);
    return errorText(fallbackCode ?? "ERR_CLIENT_INVALID_RESPONSE");
  }

  const zodError = asZodError(e);
  if (zodError) {
    const issue = zodError.issues[0];
    if (issue) return zodIssueText(issue, fallbackCode ?? FALLBACK_ERROR_CODE);
    return errorText(fallbackCode ?? FALLBACK_ERROR_CODE);
  }

  if (axios.isAxiosError<ApiErrorData>(e)) {
    if (!e.response) {
      devLog(e.code ?? e.message);
      return transportMessage(e.code);
    }

    const body = asErrorData(e.response.data);
    const code = errorCodeFromBody(body);
    if (code && hasErrorText(code)) return resolveErrorText(code, body.params);
    if (code) devLog(code);

    const status = e.response.status;
    if (STATUS_WINS.has(status)) return errorText(statusFallbackCode(status));
    return errorText(fallbackCode ?? statusFallbackCode(status));
  }

  if (e instanceof Error) devLog(e.message);
  return errorText(fallbackCode ?? FALLBACK_ERROR_CODE);
};

// With responseType "blob" the error body is a Blob too, which says nothing until read.
const withParsedBody = async (e: unknown): Promise<unknown> => {
  if (!axios.isAxiosError(e)) return e;
  const data: unknown = e.response?.data;
  if (!(data instanceof Blob) || !e.response) return e;

  try {
    e.response.data = JSON.parse(await data.text());
  } catch {
    // Not JSON: the status still names the failure.
  }
  return e;
};

export const apiFailure = async (
  e: unknown,
  fallbackCode?: ErrorCode,
): Promise<{ message: string; code: string }> => {
  const resolved = await withParsedBody(e);
  return {
    message: apiErrorMessage(resolved, fallbackCode),
    code: apiErrorCode(resolved) ?? fallbackCode ?? FALLBACK_ERROR_CODE,
  };
};

export const apiFieldErrors = (e: unknown): Record<string, string> => {
  const zodError = asZodError(e);
  if (zodError) return zodFieldErrors(zodError);
  if (!axios.isAxiosError<ApiErrorData>(e)) return {};

  const details = asErrorData(e.response?.data).details;
  if (!Array.isArray(details)) return {};

  const fieldErrors: Record<string, string> = {};
  for (const detail of details) {
    if (!detail?.field || fieldErrors[detail.field]) continue;
    const code = isCode(detail.code) ? detail.code : undefined;
    if (!code) devLog(detail.code);
    fieldErrors[detail.field] = resolveErrorText(
      code,
      { ...detail.params, field: detail.field },
      FALLBACK_FIELD_ERROR_CODE,
    );
  }
  return fieldErrors;
};

/** True when a validation detail on `field` carries exactly `code`. */
export const apiFieldHasCode = (e: unknown, field: string, code: string): boolean => {
  if (!axios.isAxiosError<ApiErrorData>(e)) return false;
  const details = asErrorData(e.response?.data).details;
  return Array.isArray(details) && details.some((d) => d?.field === field && d.code === code);
};
