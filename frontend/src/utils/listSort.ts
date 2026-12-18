import { translate } from "@/i18n";

export type ListSort = "name" | "updated";

// Getters: the label is read when the menu renders, in the language of this browser.
export const LIST_SORTS: { value: ListSort; label: string }[] = [
  {
    value: "name",
    get label() {
      return translate("common", "sort.name");
    },
  },
  {
    value: "updated",
    get label() {
      return translate("common", "sort.updated");
    },
  },
];

export const isListSort = (value: string): value is ListSort =>
  LIST_SORTS.some((sort) => sort.value === value);

export function sortList<T extends { name: string; updatedAt: string }>(items: T[], sort: ListSort): T[] {
  const sorted = [...items];
  if (sort === "updated") return sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return sorted.sort((a, b) => a.name.localeCompare(b.name));
}
