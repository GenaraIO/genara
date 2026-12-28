import { migrateSpec12To13, type MigrationResult } from "./12-to-13";
import { migrateSpec13To14 } from "./13-to-14";

export * from "./12-to-13.js";
export * from "./13-to-14.js";

/** Brings a specification of an older major up to this one, step by step. One that is current comes back as it is. */
export function migrateSpec(input: unknown): MigrationResult {
  const first = migrateSpec12To13(input);
  const second = migrateSpec13To14(first.spec);
  return { spec: second.spec, log: [...first.log, ...second.log] };
}
