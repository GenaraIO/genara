import type { ProjectSkeletonVariant } from "./ProjectSkeleton";

export type ProjectPageSkeleton = ProjectSkeletonVariant | "plugins";

const PAGE_SKELETONS: Record<string, ProjectPageSkeleton> = {
  "data-types": "cards",
  history: "history",
  plugins: "plugins",
};

/** The skeleton that looks like the project page at this path; a detail page below a list gets the list one. */
export function pickSkeletonVariant(pathname: string): ProjectPageSkeleton {
  // "/project/<slug>/<page>/..." splits into "", "project", slug, page and the rest.
  const [, , , page, ...rest] = pathname.split("/");
  if (!page) return "overview";
  if (rest.length > 0 && page !== "history") return "list";
  return PAGE_SKELETONS[page] ?? "list";
}
