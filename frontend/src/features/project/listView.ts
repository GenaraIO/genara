"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ProjectListSort } from "./api";

export type ProjectListView = "grid" | "list";

type ProjectListViewState = {
  view: ProjectListView;
  sort: ProjectListSort;
  setView: (view: ProjectListView) => void;
  setSort: (sort: ProjectListSort) => void;
};

export const useProjectListView = create<ProjectListViewState>()(
  persist(
    (set) => ({
      view: "grid",
      sort: "updated",
      setView: (view) => set({ view }),
      setSort: (sort) => set({ sort }),
    }),
    { name: "project-list-view" },
  ),
);
