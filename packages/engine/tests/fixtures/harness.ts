import type { ProjectSpecification, ProjectSpecificationAPI } from '@genara-io/model';
import { generateStack, type ApplyStackInput, type GenerateResult } from '../../src/kernel/apply';
import { MemoryStore } from '../../src/kernel/memory-store';
import { treeFingerprint } from '../../src/kernel/fingerprint';

// The kernel-only half of @genara-io/plugin-testing, kept here so the engine's tests do not depend on a package that depends on the engine.
export type StackInput = Omit<ApplyStackInput, 'spec' | 'specData'> & {
  spec?: ProjectSpecificationAPI;
  specData?: Partial<ProjectSpecification>;
};

/** Kernel tests exercise ordering and files, not spec traversal — a stub keeps them dependency-free. */
export const stubSpec = (): ProjectSpecificationAPI =>
  ({} as unknown as ProjectSpecificationAPI);

const withSpec = (input: StackInput): ApplyStackInput => ({
  ...input,
  spec: input.spec ?? stubSpec(),
  specData: (input.specData ?? {}) as ProjectSpecification,
});

export async function runStack(store: MemoryStore, input: StackInput): Promise<GenerateResult> {
  return generateStack(store, withSpec(input));
}

export function diffSnapshots(
  left: Record<string, string>,
  right: Record<string, string>,
): string[] {
  const differences: string[] = [];
  for (const path of new Set([...Object.keys(left), ...Object.keys(right)])) {
    if (!(path in left)) differences.push(`${path}: only in second run`);
    else if (!(path in right)) differences.push(`${path}: only in first run`);
    else if (left[path] !== right[path]) differences.push(`${path}: content differs`);
  }
  return differences.sort();
}

const expectClean = (result: GenerateResult, label: string): void => {
  if (result.errors.length > 0) {
    throw new Error(`${label} failed:\n${result.errors.map((error) => `  ${error}`).join('\n')}`);
  }
};

/** Same stack, two fresh runs, byte-identical trees — the determinism badge in test form. */
export async function assertDeterministic(input: StackInput): Promise<void> {
  const first = new MemoryStore();
  const second = new MemoryStore();
  expectClean(await runStack(first, input), 'assertDeterministic: first run');
  expectClean(await runStack(second, input), 'assertDeterministic: second run');

  if (treeFingerprint(first) !== treeFingerprint(second)) {
    const differences = diffSnapshots(first.snapshot(), second.snapshot());
    throw new Error(`Two runs of the same stack differ:\n${differences.join('\n')}`);
  }
}
