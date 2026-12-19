"use client";

import { useEffect } from "react";
import { LIGHT_MEDIA_QUERY, THEME_STORAGE_KEY, useThemeStore } from "@/store/themeStore";

export default function ThemeInitializer() {
  const theme = useThemeStore((state) => state.theme);
  const syncSystemTheme = useThemeStore((state) => state.syncSystemTheme);

  useEffect(() => {
    syncSystemTheme();
    const media = window.matchMedia(LIGHT_MEDIA_QUERY);
    media.addEventListener("change", syncSystemTheme);
    return () => media.removeEventListener("change", syncSystemTheme);
  }, [theme, syncSystemTheme]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY) void useThemeStore.persist.rehydrate();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return null;
}
