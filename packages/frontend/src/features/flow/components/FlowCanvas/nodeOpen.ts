import { createContext } from "react";
import type { End } from "@/features/connection/graph/model";

export const NodeOpenContext = createContext<((end: End) => void) | undefined>(undefined);
