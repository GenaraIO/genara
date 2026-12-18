"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type DataTypeView = "grid" | "list";

type DataTypeViewState = {
  view: DataTypeView;
  search: string;
  selectedStyles: string[];
  setView: (view: DataTypeView) => void;
  setSearch: (search: string) => void;
  setSelectedStyles: (selectedStyles: string[]) => void;
  clearFilters: () => void;
};

export const useDataTypeView = create<DataTypeViewState>()(
  persist(
    (set) => ({
      view: "grid",
      search: "",
      selectedStyles: [],
      setView: (view) => set({ view }),
      setSearch: (search) => set({ search }),
      setSelectedStyles: (selectedStyles) => set({ selectedStyles }),
      clearFilters: () => set({ search: "", selectedStyles: [] }),
    }),
    { name: "data-type-view" },
  ),
);
