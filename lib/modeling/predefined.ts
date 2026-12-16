// The predefined types of every language profile (SaaS migrations 20260703000000 and 20261122090000).
export const PREDEFINED_TYPES = ['STRING', 'INTEGER', 'DOUBLE', 'BOOLEAN', 'DATE', 'UNKNOWN'] as const;

export const isPredefinedType = (name: string): boolean => (PREDEFINED_TYPES as readonly string[]).includes(name);
