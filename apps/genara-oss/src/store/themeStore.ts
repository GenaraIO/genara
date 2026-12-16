import { create } from "zustand";
import { persist } from "zustand/middleware";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_ORDER: ThemePreference[] = ["system", "light", "dark"];
export const THEME_STORAGE_KEY = "theme-storage";
export const LIGHT_MEDIA_QUERY = "(prefers-color-scheme: light)";
const DEFAULT_THEME: ThemePreference = "system";

export const isThemePreference = (value: unknown): value is ThemePreference =>
  typeof value === "string" && (THEME_ORDER as readonly string[]).includes(value);

const systemPrefersLight = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia(LIGHT_MEDIA_QUERY).matches;

export const resolveTheme = (
  preference: ThemePreference,
  prefersLight = systemPrefersLight(),
): ResolvedTheme => {
  if (preference !== "system") return preference;
  return prefersLight ? "light" : "dark";
};

const applyTheme = (preference: ThemePreference) => {
  if (typeof document === "undefined") return;
  document.body.setAttribute("data-theme", resolveTheme(preference));
};

// Serialized via toString() into an inline script, so it must not touch anything outside its own body.
function paintStoredTheme(storageKey: string, lightQuery: string) {
  try {
    const preference = JSON.parse(localStorage.getItem(storageKey) ?? "null")?.state?.theme;
    const light = preference === "light" || (preference !== "dark" && matchMedia(lightQuery).matches);
    document.body.setAttribute("data-theme", light ? "light" : "dark");
  } catch {
    // Unreadable storage keeps the server-rendered dark default.
  }
}

// Runs during HTML parse, so a light choice never paints dark first; the arguments are constants only.
export const THEME_BOOT_SCRIPT = `(${paintStoredTheme.toString()})(${JSON.stringify(
  THEME_STORAGE_KEY,
)}, ${JSON.stringify(LIGHT_MEDIA_QUERY)})`;

type ThemeState = {
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
  cycleTheme: () => void;
  syncSystemTheme: () => void;
};

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      theme: DEFAULT_THEME,
      setTheme: (theme: ThemePreference) => {
        set({ theme });
        applyTheme(theme);
      },
      cycleTheme: () => {
        const next = THEME_ORDER[(THEME_ORDER.indexOf(get().theme) + 1) % THEME_ORDER.length];
        get().setTheme(next);
      },
      syncSystemTheme: () => {
        if (get().theme === "system") applyTheme("system");
      },
    }),
    {
      name: THEME_STORAGE_KEY,
      partialize: (state) => ({ theme: state.theme }),
      // Storage is editable by anyone with devtools: only a known preference may enter the store.
      merge: (persisted, current) => {
        const theme = (persisted as { theme?: unknown } | undefined)?.theme;
        return { ...current, theme: isThemePreference(theme) ? theme : current.theme };
      },
      onRehydrateStorage: () => (state) => {
        applyTheme(state?.theme ?? DEFAULT_THEME);
      },
    },
  ),
);
