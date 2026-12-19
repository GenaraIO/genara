"use client";

import { useEffect, useState } from "react";
import { projectSlugSchema } from "@core/schemas/project";
import { checkSlugAvailability } from "./api";

export const SLUG_CHECK_DEBOUNCE_MS = 400;

export type SlugAvailabilityStatus =
  | "idle"
  | "typing"
  | "checking"
  | "available"
  | "taken"
  | "error";

const formatOk = (slug: string) => projectSlugSchema.shape.slug.safeParse(slug).success;

export function useSlugAvailability(
  projectId: string,
  slug: string,
  currentSlug: string,
): SlugAvailabilityStatus {
  const [status, setStatus] = useState<SlugAvailabilityStatus>("idle");

  useEffect(() => {
    const candidate = slug.trim();
    if (candidate === currentSlug || !formatOk(candidate)) {
      setStatus("idle");
      return;
    }

    setStatus("typing");
    const controller = new AbortController();

    const timer = setTimeout(async () => {
      setStatus("checking");
      try {
        const { available } = await checkSlugAvailability(projectId, candidate, controller.signal);
        // The cleanup aborts on every keystroke; a late reply must not overwrite the newer state.
        if (!controller.signal.aborted) setStatus(available ? "available" : "taken");
      } catch {
        if (!controller.signal.aborted) setStatus("error");
      }
    }, SLUG_CHECK_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [projectId, slug, currentSlug]);

  return status;
}
