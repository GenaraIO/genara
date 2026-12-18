import type { ProjectRef } from "@/utils/routes";

const RECENT_KEY = "genara.recentProjects";
export const RECENT_LIMIT = 5;

export function readRecentProjects(): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((ref) => typeof ref === "string") : [];
  } catch {
    return [];
  }
}

// Keeps a few more than shown: a deleted or unshared project drops out without emptying the list.
export function recordRecentProject(ref: ProjectRef): string[] {
  const next = [ref, ...readRecentProjects().filter((r) => r !== ref)].slice(0, RECENT_LIMIT * 2);
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Private mode or a full quota: the list just stops surviving reloads.
  }
  return next;
}

export function clearRecentProjects(): void {
  try {
    window.localStorage.removeItem(RECENT_KEY);
  } catch {
    // Nothing stored that could be shown to the next user.
  }
}

export interface SwitcherEntry {
  ref: string;
  name: string;
  slug: string;
}

// Only refs from the reader's own list survive, so a stale store never shows a foreign project.
export function partitionProjects<T extends SwitcherEntry>(
  entries: T[],
  recent: string[],
  query: string,
): { recent: T[]; rest: T[] } {
  const needle = query.trim().toLowerCase();
  if (needle) {
    const hits = entries.filter(
      (e) => e.name.toLowerCase().includes(needle) || e.slug.toLowerCase().includes(needle),
    );
    return { recent: [], rest: hits };
  }
  const byRef = new Map(entries.map((e) => [e.ref, e]));
  const top = recent
    .map((ref) => byRef.get(ref))
    .filter((e): e is T => e !== undefined)
    .slice(0, RECENT_LIMIT);
  const shown = new Set(top.map((e) => e.ref));
  const rest = entries
    .filter((e) => !shown.has(e.ref))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return { recent: top, rest };
}
