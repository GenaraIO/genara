"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

type Named = { id: string; name: string };

// Malformed percent escapes throw; a raw segment then simply matches nothing.
export const decodeSegment = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

// An id match wins, so old UUID links keep working and get rewritten to the name.
export const findBySegment = <T extends Named>(items: readonly T[], segment: string): T | undefined => {
  const decoded = decodeSegment(segment);
  return items.find((item) => item.id === decoded) ?? items.find((item) => item.name === decoded);
};

/**
 * Resolves a URL segment (name or id) to an entity and rewrites the address to its name.
 * A rename keeps the page: the resolved id is remembered, so the stale name is not a miss.
 */
export const useNamedEntity = <T extends Named>(
  items: readonly T[] | undefined,
  segment: string,
  buildPath: (name: string) => string,
): T | undefined => {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const lastId = useRef<string | null>(null);

  const found = items ? findBySegment(items, segment) : undefined;
  const entity = found ?? (lastId.current ? items?.find((item) => item.id === lastId.current) : undefined);
  if (entity) lastId.current = entity.id;

  const target = entity ? buildPath(entity.name) : null;
  useEffect(() => {
    if (!target || target === pathname) return;
    // Not router.replace: a new segment value remounts the page, so an open modal would open twice.
    window.history.replaceState(null, "", search ? `${target}?${search}` : target);
  }, [target, pathname, search]);

  return entity;
};
