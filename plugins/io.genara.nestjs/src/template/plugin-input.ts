import type { DataTypeDefinition, TypeMappings } from "./vocabulary";
import type { ModelDeclarationSpec } from "./declaration";
import type { ConstraintMappings } from "@genara-io/plugin-sdk/declaration";

/** Kept in step with the template's input version. */
export const SUPPORTED_INPUT_VERSION = 1;

/** Everything the installed plugins contribute to one render, as the generator hands it over. */
export type PluginInput = {
  inputVersion?: number;
  dataTypes?: DataTypeDefinition[];
  typeMappings?: TypeMappings;
  /** Field constraints per selector, merged over the class-validator plugin's own. */
  constraintMappings?: ConstraintMappings;
  /** Already resolved per data type id — this template renders a decision, it does not make one. */
  declarationByDataType?: Record<string, ModelDeclarationSpec>;
};

// A silent mismatch is what made the previous template fall back to its own default without
// anyone noticing; an unknown version has to stop the render.
export function assertInputVersion(input: PluginInput): void {
  const version = input.inputVersion ?? SUPPORTED_INPUT_VERSION;
  if (version !== SUPPORTED_INPUT_VERSION) {
    throw new Error(
      `Plugin input version ${version} is not supported (expected ${SUPPORTED_INPUT_VERSION}) — generator and template are out of step`,
    );
  }
}
