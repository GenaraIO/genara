import axios from "axios";
import { errorText } from "@/i18n";
import { toast, useToastStore } from "@/store/toastStore";

// Gateway and availability answers: the service is down or unreachable, the request itself is fine.
const OUTAGE_STATUSES = new Set([502, 503, 504]);

let standingToastId: string | undefined;

export const isServiceOutage = (error: unknown): boolean => {
  if (!axios.isAxiosError(error) || axios.isCancel(error)) return false;
  return error.response ? OUTAGE_STATUSES.has(error.response.status) : true;
};

/** Turns failing services into one standing toast, however many queries ran into them. */
export function handleServiceOutage(error: unknown, retry: () => void): void {
  if (!isServiceOutage(error)) return;
  if (typeof window === "undefined") return;
  const isShowing = useToastStore.getState().toasts.some((shown) => shown.id === standingToastId);
  if (isShowing) return;

  standingToastId = toast.error(errorText("ERR_CLIENT_SERVICES_DOWN"), {
    detail: errorText("ERR_CLIENT_SERVICES_DOWN_DETAIL"),
    duration: Number.POSITIVE_INFINITY,
    action: { label: errorText("ERR_CLIENT_SERVICES_DOWN_RETRY"), onClick: retry },
  });
}
