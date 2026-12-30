import type { ModelImpactArgs } from '../types.js';
import { showImpact } from '../impact.js';

/** `model impact`: show what a change of one thing reaches: what names it, what calls that, and what lies behind it */
export async function modelImpact(args: ModelImpactArgs): Promise<void> {
  await showImpact(args.element, args.projectId);
}
