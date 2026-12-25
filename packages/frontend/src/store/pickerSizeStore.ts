import { create } from "zustand";
import { persist } from "zustand/middleware";

export type PickerSize = { w: number; h: number };

/** How large somebody has pulled the list to pick elements from; it opens like that again. */
export const usePickerSizeStore = create<{ size?: PickerSize; setSize: (size: PickerSize) => void }>()(
  persist((set) => ({ setSize: (size) => set({ size }) }), { name: "genara-picker-size" }),
);
