import type { ParsedEnvEntry } from './parseEnv';
import {
  hasNoValue,
  type EnvironmentVariable,
  type EnvironmentVariableValueKind,
} from './types';

export type ImportConflictMode = 'keep' | 'overwrite';

export type ImportServiceState = 'notSet' | 'same' | 'differs';

export type ImportServiceEffect = {
  serviceId: string;
  currentValue?: string;
  hasOwnValue: boolean;
  state: ImportServiceState;
};

export type ImportGroup = 'created' | 'changed' | 'identical';

export type ImportRow = {
  key: string;
  value: string;
  kind: EnvironmentVariableValueKind;
  masked: boolean;
  group: ImportGroup;
  effects: ImportServiceEffect[];
  writeCount: number;
  isSkipped: boolean;
};

export type ImportConflict = {
  serviceId: string;
  key: string;
  ownValue: string;
};

export type ImportPlan = {
  created: ImportRow[];
  changed: ImportRow[];
  identical: ImportRow[];
  conflicts: ImportConflict[];
  importedCount: number;
};

type BuildImportPlanInput = {
  entries: ParsedEnvEntry[];
  existing: EnvironmentVariable[];
  targetServiceIds: string[];
  skippedKeys: string[];
  maskedKeys: string[];
  conflictMode: ImportConflictMode;
};

const effectFor = (
  serviceId: string,
  importedValue: string,
  current: EnvironmentVariable | undefined,
): ImportServiceEffect => {
  const ownValue = current?.overrides[serviceId];
  const inherits = current?.serviceIds.includes(serviceId) ?? false;
  const currentValue =
    ownValue ?? (inherits ? (current?.value ?? undefined) : undefined);

  return {
    serviceId,
    currentValue,
    hasOwnValue: ownValue !== undefined,
    state:
      currentValue === undefined
        ? 'notSet'
        : currentValue === importedValue
          ? 'same'
          : 'differs',
  };
};

const groupOf = (effects: ImportServiceEffect[]): ImportGroup => {
  if (effects.some((effect) => effect.state === 'differs')) return 'changed';
  if (effects.some((effect) => effect.state === 'notSet')) return 'created';
  return 'identical';
};

export function buildImportPlan({
  entries,
  existing,
  targetServiceIds,
  skippedKeys,
  maskedKeys,
  conflictMode,
}: BuildImportPlanInput): ImportPlan {
  const plan: ImportPlan = {
    created: [],
    changed: [],
    identical: [],
    conflicts: [],
    importedCount: 0,
  };

  for (const entry of entries) {
    const current = existing.find((variable) => variable.key === entry.key);
    // A secret or a file takes no value, so a value from the import file is never written to it.
    const isSkipped = skippedKeys.includes(entry.key) || (current !== undefined && hasNoValue(current));
    const effects = targetServiceIds.map((serviceId) =>
      effectFor(serviceId, entry.value, current),
    );

    const row: ImportRow = {
      key: entry.key,
      value: entry.value,
      kind: current?.kind ?? 'plaintext',
      masked: current?.masked ?? maskedKeys.includes(entry.key),
      group: groupOf(effects),
      effects,
      writeCount: effects.filter(
        (effect) =>
          effect.state === 'notSet' ||
          (effect.state === 'differs' &&
            !(effect.hasOwnValue && conflictMode === 'keep')),
      ).length,
      isSkipped,
    };

    if (!isSkipped) {
      plan.conflicts.push(
        ...effects
          .filter((effect) => effect.state === 'differs' && effect.hasOwnValue)
          .map((effect) => ({
            serviceId: effect.serviceId,
            key: entry.key,
            ownValue: effect.currentValue as string,
          })),
      );
    }

    if (row.group === 'created') plan.created.push(row);
    else if (row.group === 'changed') plan.changed.push(row);
    else plan.identical.push(row);
  }

  plan.importedCount = [...plan.created, ...plan.changed].filter(
    (row) => !row.isSkipped && row.writeCount > 0,
  ).length;

  return plan;
}
