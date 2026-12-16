import { createContext } from "react";
import type { WorkflowNodeData } from "../../flow";

export const NodeOpenContext = createContext<((node: WorkflowNodeData) => void) | undefined>(undefined);
