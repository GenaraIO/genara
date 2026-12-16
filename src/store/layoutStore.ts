import { create } from "zustand";
import { persist } from "zustand/middleware";

export const SIDEBAR_STORAGE_KEY = "layout-storage";

// Below this width the sidebar is a drawer over the content instead of a column beside it.
export const SIDEBAR_DRAWER_QUERY = "(max-width: 1023px)";

// SidebarStateScript sets this before first paint; syncing it here keeps CSS and React agreeing.
const applySidebarAttribute = (collapsed: boolean) => {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-sidebar", collapsed ? "collapsed" : "expanded");
};

const isDrawerViewport = () =>
  typeof window !== "undefined" && window.matchMedia(SIDEBAR_DRAWER_QUERY).matches;

type LayoutState = {
  isSidebarCollapsed: boolean;
  isDrawerOpen: boolean;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setDrawerOpen: (open: boolean) => void;
};

export const useLayoutStore = create<LayoutState>()(
  persist(
    (set, get) => ({
      isSidebarCollapsed: false,
      isDrawerOpen: false,
      toggleSidebar: () => {
        if (isDrawerViewport()) get().setDrawerOpen(!get().isDrawerOpen);
        else get().setSidebarCollapsed(!get().isSidebarCollapsed);
      },
      setSidebarCollapsed: (collapsed) => {
        applySidebarAttribute(collapsed);
        set({ isSidebarCollapsed: collapsed });
      },
      setDrawerOpen: (open) => set({ isDrawerOpen: open }),
    }),
    {
      name: SIDEBAR_STORAGE_KEY,
      // The drawer is per visit: a reload on a phone must not open it over the page.
      partialize: (state) => ({ isSidebarCollapsed: state.isSidebarCollapsed }),
      onRehydrateStorage: () => (state) => applySidebarAttribute(state?.isSidebarCollapsed ?? false),
    },
  ),
);
