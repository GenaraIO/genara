import type { DatabaseKind as DatabaseKindValue, DocumentValidation as DocumentValidationValue, EnumDefinition } from '@genara-io/model';
import type { DatabaseKind, DocumentValidation, EnumKind, EnvironmentVariableKind, ProjectArchitecture } from '../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import type { VariableKind } from './variables';

// The generated client names an enum member in PascalCase; the API, the history and the specification speak the value the column holds.
function buildEnumCodec<Value extends string, Member extends string>(members: Record<Value, Member>) {
  const values = Object.fromEntries(Object.entries(members).map(([value, member]) => [member, value])) as Record<Member, Value>;
  return {
    toMember: (value: Value): Member => members[value],
    toValue: (member: Member): Value => values[member],
    /** The member a text names, or undefined when it is no value of the enum. */
    findMember: (text: unknown): Member | undefined => (typeof text === 'string' && Object.hasOwn(members, text) ? members[text as Value] : undefined),
  };
}

export type ArchitectureValue = 'microservice' | 'monolith' | 'serverless' | 'event-driven';

export const architectures = buildEnumCodec<ArchitectureValue, ProjectArchitecture>({ microservice: 'Microservice', monolith: 'Monolith', serverless: 'Serverless', 'event-driven': 'EventDriven' });

export const databaseKinds = buildEnumCodec<DatabaseKindValue, DatabaseKind>({ relational: 'Relational', collection: 'Collection', keyvalue: 'Keyvalue', vector: 'Vector' });

export const documentValidations = buildEnumCodec<DocumentValidationValue, DocumentValidation>({ strict: 'Strict', warn: 'Warn', off: 'Off' });

export const enumKinds = buildEnumCodec<EnumDefinition['kind'], EnumKind>({ string: 'String', number: 'Number' });

const variableKinds = buildEnumCodec<VariableKind | 'masked', EnvironmentVariableKind>({ plaintext: 'Plaintext', masked: 'Masked', secret: 'Secret', file: 'File' });

export const toVariableKindMember = (kind: VariableKind): EnvironmentVariableKind => variableKinds.toMember(kind);

/** A masked variable of an old row is a plain one whose value is not kept. */
export function readVariableKind(member: EnvironmentVariableKind): VariableKind {
  const value = variableKinds.toValue(member);
  return value === 'masked' ? 'plaintext' : value;
}
