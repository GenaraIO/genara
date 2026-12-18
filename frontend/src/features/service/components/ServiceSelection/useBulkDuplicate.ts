"use client";

import { useState } from "react";
import { translate } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useServiceMutations } from "../../hooks";
import type { ServiceResponse } from "../../types";
import { runForEachService, type BulkOutcome } from "./runForEachService";

const joinNames = (outcomes: BulkOutcome<unknown>[]) => outcomes.map((outcome) => outcome.service.name).join(", ");

function reportDuplicates(toastId: string, outcomes: BulkOutcome<ServiceResponse>[]) {
  const copies = outcomes.flatMap((outcome) => (outcome.result ? [outcome.result] : []));
  const failed = outcomes.filter((outcome) => outcome.error !== undefined);

  if (failed.length === 0) {
    toast.update(toastId, {
      variant: "success",
      message: translate("service", "bulk.duplicated", { count: copies.length }),
      detail: copies.map((copy) => copy.name).join(", "),
      progress: undefined,
    });
    return;
  }

  const notDuplicated = translate("service", "bulk.notDuplicated", { names: joinNames(failed) });
  toast.update(toastId, {
    variant: copies.length === 0 ? "error" : "warning",
    message:
      copies.length === 0
        ? apiErrorMessage(failed[0].error, "ERR_CLIENT_SERVICE_DUPLICATE_FAILED")
        : translate("service", "bulk.duplicatedPartly", { done: copies.length, total: outcomes.length }),
    detail: notDuplicated,
    progress: undefined,
  });
}

// Copies one service after the other, with a running toast that settles into what happened.
export function useBulkDuplicate(projectId: string) {
  const { duplicate } = useServiceMutations(projectId);
  const [isDuplicating, setIsDuplicating] = useState(false);

  const duplicateAll = async (services: ServiceResponse[]) => {
    setIsDuplicating(true);
    const total = services.length;
    const toastId = toast.running(translate("service", "bulk.duplicating", { count: total }), {
      detail: translate("service", "bulk.progress", { done: 0, total }),
      progress: 0,
    });
    const outcomes = await runForEachService(
      services,
      (service) => duplicate.mutateAsync(service.id),
      (_outcome, index) =>
        toast.update(toastId, {
          detail: translate("service", "bulk.progress", { done: index + 1, total }),
          progress: (index + 1) / total,
        }),
    );
    reportDuplicates(toastId, outcomes);
    setIsDuplicating(false);
    return outcomes;
  };

  return { duplicateAll, isDuplicating };
}
