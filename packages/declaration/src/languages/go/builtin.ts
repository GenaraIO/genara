import type { ModelDeclarationSpec } from '../../core/render.js';

/** The struct tag every Go style starts from: the spec name on the wire for JSON and for Gin's query and form binding. */
export const GO_WIRE_TAGS = 'json:"{value}{optional}" form:"{value}"';

/** Shapes a Go project can produce without any validator plugin. */
export const GO_BUILTINS: Record<string, ModelDeclarationSpec> = {
  struct: {
    id: 'struct',
    strategy: '',
    language: 'go',
    header: 'type {TypeName} struct {',
    footer: '}',
    fieldLine: `\t{name} {type} \`${GO_WIRE_TAGS}\``,
    emptyBody: '',
    optionalMarker: ',omitempty',
    // The renderer makes a nullable value a pointer; the template tells the editor that null is said.
    nullableTemplate: '*{type}',
    validation: 'none',
  },
};
