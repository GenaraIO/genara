import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import {
  assertDeterministic,
  runStack,
  stubSpec,
  type StackInput,
} from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import type { ProjectSpecification } from '@genara-io/model';
import manifestJson from '../plugin.json';
import module, { TOFU_ROOT } from '../src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

const stack = (): StackInput => ({
  plugins: [{ manifest, module }],
  services: [],
  spec: stubSpec(),
  specData: MINI_SPEC,
});

function tofuValidate(store: MemoryStore): { ok: boolean; out: string; providersMissing: boolean } {
  const root = mkdtempSync(join(tmpdir(), 'node-tofu-'));
  try {
    for (const path of store.list()) {
      if (!path.startsWith(`${TOFU_ROOT}/`) || !path.endsWith('.tf')) continue;
      const target = join(root, path.slice(TOFU_ROOT.length + 1));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, store.read(path)!);
    }
    const result = Bun.spawnSync(['tofu', 'validate'], { cwd: root, stderr: 'pipe', stdout: 'pipe' });
    const out = `${result.stdout.toString()}\n${result.stderr.toString()}`;
    return { ok: result.exitCode === 0, out, providersMissing: out.includes('Missing required provider') };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('genara/k3s', () => {
  it('writes an applyable tofu root', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    for (const file of ['versions.tf', 'variables.tf', 'nodes.tf', 'main.tf', 'outputs.tf']) {
      expect(store.read(`${TOFU_ROOT}/${file}`)).not.toBeNull();
    }
  });

  /** The provider takes the config FILE's contents. Measured: a map is rejected outright. */
  it('encodes the k3s config as a string, not a map', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const main = store.read(`${TOFU_ROOT}/main.tf`)!;
    expect(main).toContain('config = yamlencode({');
    expect(main).toContain('string\n  # required, but have object');
  });

  /** The kubelet starts its CSI watcher once. Limits applied afterwards do not heal a live node. */
  it('orders the kernel limits before the first cluster start', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());

    expect(store.read(`${TOFU_ROOT}/main.tf`)).toContain('depends_on = [terraform_data.node_sysctls]');
    const nodes = store.read(`${TOFU_ROOT}/nodes.tf`)!;
    expect(nodes).toContain('EXACTLY ONCE');
    // host and user in the trigger, or pointing at another machine looks already-applied.
    expect(nodes).toContain('host        = each.value.host');
  });

  it('applies the host setup to every node, not just the first', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const nodes = store.read(`${TOFU_ROOT}/nodes.tf`)!;
    expect(nodes).toContain('for_each = length(var.node_sysctls) > 0 ? local.nodes : {}');
    expect(nodes).toContain('for key, agent in var.agent_nodes');
  });

  it('takes key PATHS and never key contents, and says so', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());

    expect(store.read(`${TOFU_ROOT}/variables.tf`)).toContain('PATH to the private key, never its contents');
    const example = store.read(`${TOFU_ROOT}/terraform.tfvars.example`)!;
    expect(example).toContain('PATHS AND NAMES ONLY');
    expect(example).toContain('ssh_private_key_path');
    // No value is ever filled in for the reader.
    expect(example).toContain('cluster_name         = ""');
  });

  it('names the provider weakness instead of hiding it', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const variables = store.read(`${TOFU_ROOT}/variables.tf`)!;
    expect(variables).toContain('KNOWN WEAKNESS');
    expect(variables).toContain('no sudo or privilege-escalation field');
  });

  /** Two artifacts of different natures: an applyable root AND the steps between the applies. */
  it('writes an ordered genesis document including the waiting step', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const genesis = store.read('GENESIS.md')!;

    expect(genesis).toContain('## 3 — Wait');
    expect(genesis).toContain('There is nothing to type here');
    // The rule that must survive into generated projects.
    expect(genesis).toContain('Never unattended');
    // And the order that costs an afternoon when reversed.
    expect(genesis).toContain('Unseal first, then judge');
  });

  it('warns that the cluster name addresses state', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    expect(store.read(`${TOFU_ROOT}/variables.tf`)).toContain('ADDRESSES STATE');
    expect(store.read('GENESIS.md')).toContain('The name that addresses state');
    expect(store.read('GENESIS.md')).toContain('does not rename what already exists');
  });

  it('the generated root passes tofu validate', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());

    const validated = tofuValidate(store);
    if (!validated.ok && validated.providersMissing) {
      expect(validated.out).not.toContain('Invalid block definition');
      expect(validated.out).not.toContain('Unsupported argument');
      expect(validated.out).not.toContain('Duplicate');
      expect(validated.out).not.toContain('Reference to undeclared');
      expect(validated.out).not.toContain('Incorrect attribute value type');
      return;
    }
    expect(validated.out).not.toContain('Error:');
    expect(validated.ok).toBe(true);
    // Shells out to the real tofu: 1.7s on the CI runner against bun's 5s default (measured
    // 2026-09-08, the same margin that timed out io.genara.helm's helm test).
  }, 30_000);

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });

  it('rewrites GENESIS.md on a second render when the slug changes', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());

    const updated = structuredClone(MINI_SPEC) as ProjectSpecification;
    updated.slug = 'renamed-cluster';
    await runStack(store, { ...stack(), specData: updated });

    expect(store.read('GENESIS.md')).toContain('renamed-cluster');
  });
});
