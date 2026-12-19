export { useAccessMatrix, useAccessControlMutations } from "./hooks";
export { isWorld } from "./model/entries";
export { default as AccessScreen } from "./components/AccessScreen/AccessScreen";
export type {
  AccessMatrixResponse,
  AccessMatrixActor,
  AccessMatrixEndpoint,
  AccessActorType,
  AccessEntry,
} from "@core/schemas/access-control";
