// A cascade delete carries the plan hash of the can-delete check the user saw; no plan means a plain delete.
export const buildCascadeParams = (plan?: string): { cascade: "true"; plan: string } | undefined =>
  plan ? { cascade: "true", plan } : undefined;
