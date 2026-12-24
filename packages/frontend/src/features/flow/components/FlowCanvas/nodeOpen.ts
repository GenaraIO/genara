import { createContext } from "react";
import type { FlowNodeData } from "../../canvas";

export const NodeOpenContext = createContext<((node: FlowNodeData) => void) | undefined>(undefined);
