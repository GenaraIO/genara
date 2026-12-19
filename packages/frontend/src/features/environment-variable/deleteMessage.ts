import { translate } from "@/i18n";
import type { CanDeleteResult } from "@core/schemas/reference-check";
import type { EnvironmentVariable } from "./types";

// Shared by the list and the detail page so one deletion is never described two ways.
export function deleteVariableMessage(variable: Pick<EnvironmentVariable, "key" | "serviceIds">): string {
  if (variable.serviceIds.length === 0) return translate("variables", "deleteNone", { key: variable.key });

  return translate("variables", "deleteSome", { key: variable.key, count: variable.serviceIds.length });
}

// Every service that loses the key, listed in full: the panel scrolls, so a long list needs no cut-off.
export function buildVariableServiceReferences(
  variable: Pick<EnvironmentVariable, "serviceIds">,
  serviceNameOf: (serviceId: string) => string,
): CanDeleteResult {
  return {
    canDelete: variable.serviceIds.length === 0,
    references: [
      {
        type: "service",
        label: "Services",
        items: variable.serviceIds.map((serviceId) => ({ id: serviceId, label: serviceNameOf(serviceId) })),
      },
    ],
  };
}
