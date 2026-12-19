import type { FieldConstraints } from "@genara-io/plugin-sdk/declaration";
import type { EnumValue } from "@core/schemas/enum";

export interface Field {
  id: string;
  name: string;
  description?: string;
  type: string;
  isRequired: boolean;
  // The value may be null, apart from may be absent; unset means it may not.
  isNullable?: boolean;
  isArray: boolean;
  // Unset for our own predefined types.
  typePlugin?: string;
  // Library-neutral; null means the user cleared them, so the save clears the stored ones too.
  constraints?: FieldConstraints | null;
  // Carried through the form so a rename does not drop the reference; the form does not edit them.
  enumId?: string;
  enumValues?: EnumValue[];
  // The rule set the field follows; null detaches it on save, like constraints.
  ruleSetId?: string | null;
}

export type PrefilledField = Omit<Field, "id">;
