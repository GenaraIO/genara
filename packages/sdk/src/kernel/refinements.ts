import type { ProjectSpecification } from '@genara-io/sdk-spec';

type Refinement = { fieldId: string; type: string };

const refinementsOf = (spec: ProjectSpecification): Refinement[] =>
  (spec.plugins ?? [])
    .filter((entry) => entry.enabled)
    .flatMap((entry) => (entry as { refinements?: Refinement[] }).refinements ?? []);

/**
 * The spec as plugins render it: a field that stores its base form (`DOUBLE`) takes the type its
 * installation refines it to (`MONEY`). The type comes from a plugin's `contributes.dataTypes`, whose
 * `base` is what a target without a mapping falls back to, so this never has to know which plugin
 * renders what. Returns the same object when nothing is refined; a stale refinement (field gone) is skipped.
 */
export function applyRefinements(spec: ProjectSpecification): ProjectSpecification {
  const refinements = refinementsOf(spec);
  if (refinements.length === 0) return spec;

  const refined = structuredClone(spec);
  for (const { fieldId, type } of refinements) {
    const field = refined.fields?.[fieldId];
    if (!field) continue;

    const known = Object.entries(refined.dataTypes).find(([, candidate]) => candidate.isPredefined && candidate.name === type);
    const stored = refined.dataTypes[field.dataTypeId];
    if (known) field.dataTypeId = known[0];
    else if (stored) {
      refined.dataTypes[type] = { ...stored, id: type, name: type, isPredefined: true };
      field.dataTypeId = type;
    }
  }
  return refined;
}
