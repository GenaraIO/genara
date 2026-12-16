import type { Plugin } from "./types";

export type PluginTreeNode = {
  plugin: Plugin;
  children: PluginTreeNode[];
  // Non-empty fails every export while enabled: plugin-sdk's validateStack aborts the whole run.
  unmetDependencies: string[];
  // Dependencies beyond the one this node hangs under, so a second parent is not silently lost.
  otherDependencies: string[];
};

const idOf = (plugin: Plugin): string => plugin.manifest.id;
const dependencyIdsOf = (plugin: Plugin): string[] =>
  Object.keys(plugin.manifest.dependencies ?? {});

export function buildPluginTree(plugins: Plugin[]): PluginTreeNode[] {
  const byId = new Map(plugins.map((plugin) => [idOf(plugin), plugin]));
  const enabled = new Set(plugins.filter((p) => p.installation.enabled).map(idOf));

  const reachableFrom = (start: string): Set<string> => {
    const seen = new Set<string>();
    const pending = [...dependencyIdsOf(byId.get(start)!)];
    while (pending.length > 0) {
      const id = pending.pop()!;
      if (seen.has(id) || !byId.has(id)) continue;
      seen.add(id);
      pending.push(...dependencyIdsOf(byId.get(id)!));
    }
    return seen;
  };

  // The most specific dependency is the parent: one that another listed dependency already
  // builds on (postgresql under sqlalchemy) is skipped. A dependency the catalog does not
  // serve cannot be a parent, but it is still unmet.
  const parentIdOf = (plugin: Plugin): string | null => {
    const candidates = dependencyIdsOf(plugin).filter((id) => byId.has(id) && id !== idOf(plugin));
    const covered = new Set(candidates.flatMap((id) => [...reachableFrom(id)]));
    return candidates.find((id) => !covered.has(id)) ?? candidates[0] ?? null;
  };

  // The kernel rejects cycles at publish; this only keeps nesting finite: a plugin in one becomes a root.
  const inCycle = (plugin: Plugin): boolean => {
    const seen = new Set<string>();
    let current: string | null = idOf(plugin);
    while (current !== null) {
      if (seen.has(current)) return true;
      seen.add(current);
      const above = byId.get(current);
      current = above ? parentIdOf(above) : null;
    }
    return false;
  };

  const nodeOf = (plugin: Plugin): PluginTreeNode => {
    const dependencies = dependencyIdsOf(plugin);
    const parent = parentIdOf(plugin);
    return {
      plugin,
      children: [],
      unmetDependencies: dependencies.filter((id) => !enabled.has(id)),
      otherDependencies: dependencies.filter((id) => id !== parent),
    };
  };

  const nodes = new Map(plugins.map((plugin) => [idOf(plugin), nodeOf(plugin)]));
  const roots: PluginTreeNode[] = [];

  for (const plugin of plugins) {
    const node = nodes.get(idOf(plugin))!;
    const parent = parentIdOf(plugin);
    const parentNode = parent === null ? undefined : nodes.get(parent);
    if (parentNode && !inCycle(plugin)) parentNode.children.push(node);
    else roots.push(node);
  }

  const sortByLabel = (a: PluginTreeNode, b: PluginTreeNode) =>
    (a.plugin.manifest.displayName ?? a.plugin.manifest.id).localeCompare(
      b.plugin.manifest.displayName ?? b.plugin.manifest.id,
    );

  const sortDeep = (list: PluginTreeNode[]): PluginTreeNode[] => {
    list.sort(sortByLabel);
    for (const node of list) sortDeep(node.children);
    return list;
  };

  return sortDeep(roots);
}

// Keeps a node when it or any descendant matches, so filtering never orphans a child.
export function filterPluginTree(
  nodes: PluginTreeNode[],
  matches: (plugin: Plugin) => boolean,
): PluginTreeNode[] {
  const kept: PluginTreeNode[] = [];
  for (const node of nodes) {
    const children = filterPluginTree(node.children, matches);
    if (matches(node.plugin) || children.length > 0) kept.push({ ...node, children });
  }
  return kept;
}

export type FlatPluginTreeRow = {
  node: PluginTreeNode;
  depth: number;
  // How many rows a collapsed node is hiding, counted through the whole subtree.
  hiddenCount: number;
};

const subtreeSize = (nodes: PluginTreeNode[]): number =>
  nodes.reduce((total, node) => total + 1 + subtreeSize(node.children), 0);

export function flattenPluginTree(
  nodes: PluginTreeNode[],
  isCollapsed: (pluginId: string) => boolean = () => false,
  depth = 0,
): FlatPluginTreeRow[] {
  return nodes.flatMap((node) => {
    const collapsed = node.children.length > 0 && isCollapsed(idOf(node.plugin));
    return [
      { node, depth, hiddenCount: collapsed ? subtreeSize(node.children) : 0 },
      ...(collapsed ? [] : flattenPluginTree(node.children, isCollapsed, depth + 1)),
    ];
  });
}
