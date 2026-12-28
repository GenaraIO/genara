import type { ProjectSpecification } from '@genara-io/model';

type Refinement = { fieldId: string; type: string };

const listRefinements = (spec: ProjectSpecification): Refinement[] =>
  (spec.plugins ?? []).flatMap((entry) =>
    entry.appliesTo.flatMap(({ type, id, configuration }) => (type === 'field' && typeof configuration?.type === 'string' ? [{ fieldId: id, type: configuration.type }] : [])),
  );

/**
 * The spec as plugins render it: a field that stores its base form (`DOUBLE`) takes the type a
 * plugin that applies to it refines it to (`MONEY`). The type comes from a plugin's `contributes.dataTypes`, whose
 * `base` is what a target without a mapping falls back to, so this never has to know which plugin
 * renders what. Returns the same object when nothing is refined; a stale refinement (field gone) is skipped.
 */
export function applyRefinements(spec: ProjectSpecification): ProjectSpecification {
  const refinements = listRefinements(spec);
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
