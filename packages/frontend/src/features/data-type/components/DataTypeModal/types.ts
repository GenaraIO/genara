import type { PrefilledField } from "../../types";
import type { DataTypeResponse } from "@core/schemas/data-type";

export type { Field, PrefilledField } from "../../types";

export interface Props {
  projectId: string;
  dataType?: DataTypeResponse;
  initialName?: string;
  initialFields?: PrefilledField[];
  onCreated?: (dataType: DataTypeResponse) => void;
  onClose: () => void;
}
