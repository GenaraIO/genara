import { describe, it, expect } from "bun:test";
import { ProjectSpecificationSchema } from "@/types/project-specification.js";

/**
 * `project-specification.ts` has two halves. The upper half is a hand-copied
 * `z.ZodObject<{...}>` type annotation (`:23-344`). The lower half is the real
 * `z.object({...})` schema definition (`:345-381`).
 * Nothing forces the two to stay in sync. The `declarationStyle` commit `fb19fca`
 * had to update the annotation by hand. The `description: any` on `deploymentTechnologyPlugins`
 * (see open-libraries-project-specification-ts-src-types-project-specification-ts.md)
 * is the kind of drift that can happen without anything turning red.
 *
 * This test is the "cheap middle way" from that entry. It does not derive the annotation,
 * because that would make the generated `.d.ts` larger and its error messages unreadable.
 * Instead it compares the `.shape` keys at runtime with the names in the annotation.
 * If a field leaves the annotation, or a field joins the schema without the annotation,
 * this test fails instead of drifting silently.
 */
describe("ProjectSpecificationSchema — Annotation vs. Schema-Shape", () => {
  it("top-level shape keys match the hand-written annotation", () => {
    // Must match the field names in project-specification.ts:24-333 line by line.
    // Use the order of the annotation, not of the definition, so a diff shows at once which field is meant.
    const annotatedKeys = [
      "id",
      "createdAt",
      "updatedAt",
      "name",
      "slug",
      "description",
      "variables",
      "dataTypes",
      "derivations",
      "fields",
      "services",
      "events",
      "endpoints",
      "functions",
      "connections",
      "flows",
      "actors",
      "workloads",
      "cronJobs",
      "variableServiceAssociations",
      "endpointResponseDataTypeAssociations",
      "relations",
      "tables",
      "collections",
      "databases",
      "externalTools",
      "enums",
      "ruleSets",
      "plugins",
    ];

    expect(Object.keys(ProjectSpecificationSchema.shape)).toEqual(
      annotatedKeys,
    );
  });

  // Inherits the finding on deploymentTechnologyPlugins (`description: any` in the annotation,
  // `z.ZodOptional<z.ZodString>` at runtime). It removed the field's type for consumers without touching validation.
  // Both fields are gone in 10.0.0. `plugins` is the only remaining array of objects, so it carries the same risk.
  it("plugins element shape matches the hand-written annotation", () => {
    const inner = (ProjectSpecificationSchema.shape.plugins as any).unwrap();

    expect(Object.keys(inner.element.shape)).toEqual([
      "id",
      "version",
      "enabled",
      "configuration",
      "serviceIds",
      "serviceConfiguration",
      "databaseIds",
      "refinements",
      "cronJobIds",
      "toolIds",
    ]);
  });
});
