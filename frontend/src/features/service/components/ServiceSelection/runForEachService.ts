import type { ServiceResponse } from "../../types";

export interface BulkOutcome<T> {
  service: ServiceResponse;
  result?: T;
  error?: unknown;
}

// One request at a time: a refusal stays tied to its service, and copies take their free names in order.
export async function runForEachService<T>(
  services: ServiceResponse[],
  action: (service: ServiceResponse) => Promise<T>,
  onSettled?: (outcome: BulkOutcome<T>, index: number) => void,
): Promise<BulkOutcome<T>[]> {
  const outcomes: BulkOutcome<T>[] = [];
  for (const [index, service] of services.entries()) {
    let outcome: BulkOutcome<T>;
    try {
      outcome = { service, result: await action(service) };
    } catch (error) {
      outcome = { service, error };
    }
    outcomes.push(outcome);
    onSettled?.(outcome, index);
  }
  return outcomes;
}
