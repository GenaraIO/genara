import type { FieldConstraints } from './declaration/core/constraints.js';

/** The subset of ProjectSpecification the engine iterates over. Mirrors project-specification-ts. */

export type FieldSpec = {
  id: string;
  name: string;
  /** Id of a PredefinedDataType (`STRING`, `INTEGER`, …) or of another DataType. */
  dataTypeId: string;
  isRequired: boolean;
  isArray: boolean;
  /** Set by the user; marks the field as personal data for the compliance provider. */
  pii?: boolean;
  generated?: boolean;
  /** Library-neutral validation; the declaration style decides how it is rendered. */
  constraints?: FieldConstraints;
};

export type DataTypeSpec = {
  id: string;
  name: string;
  fields: FieldSpec[];
  /** Which declaration style this type is generated as; falls back to the resolved default. */
  declarationStyle?: string;
  /** Plugin contributing that style; absent means built-in. */
  declarationStylePlugin?: string;
  serviceIds?: string[];
};

export type EndpointSpec = {
  id: string;
  path: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  operation: string;
  serviceId: string;
  requestTypeId?: string;
  responseTypeId?: string;
  requiresAuth?: boolean;
  allowedActors?: string[];
};

export type ServiceSpec = {
  id: string;
  name: string;
  language: string;
  framework: string;
  port?: number;
  exposedAt?: string;
  database?: string;
  calls?: string[];
};

export type ProjectSpec = {
  id: string;
  name: string;
  services: ServiceSpec[];
  dataTypes: DataTypeSpec[];
  endpoints: EndpointSpec[];
};

/** What the generator resolves before rendering: language, framework and the chosen strategies. */
export type Target = {
  language: string;
  framework: string;
  strategies: string[];
};

export const serviceOf = (spec: ProjectSpec, serviceId: string): ServiceSpec | undefined =>
  spec.services.find((service) => service.id === serviceId);

export const dataTypesOf = (spec: ProjectSpec, serviceId: string): DataTypeSpec[] =>
  spec.dataTypes.filter(
    (dataType) => !dataType.serviceIds?.length || dataType.serviceIds.includes(serviceId),
  );

export const endpointsOf = (spec: ProjectSpec, serviceId: string): EndpointSpec[] =>
  spec.endpoints.filter((endpoint) => endpoint.serviceId === serviceId);

export const targetOf = (service: ServiceSpec, strategies: string[]): Target => ({
  language: service.language,
  framework: service.framework,
  strategies: [...strategies].sort(),
});

// Specific to general, first hit wins — but additive fields (imports, annotations) merge across
// every hit, so a prisma mapping cannot swallow the class-validator decorators.
export function selectorChain(target: Target): string[] {
  const { language, framework, strategies } = target;
  const chain: string[] = [];

  if (strategies.length > 0) {
    chain.push([language, framework, ...strategies].join('+'));
    for (const strategy of strategies) chain.push([language, framework, strategy].join('+'));
    for (const strategy of strategies) chain.push([language, strategy].join('+'));
  }
  chain.push([language, framework].join('+'));
  chain.push(language);

  return [...new Set(chain)];
}
