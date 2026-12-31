import type { Column } from '@genara-io/model';

// Exactly updated_at or updatedAt; a longer or otherwise written name is an ordinary column.
const UPDATE_TIME_NAME = /^updated(?:_at|At)$/;

/** The time a row last changed: the client sets it on every write. */
export const isUpdateTime = (column: Column): boolean => UPDATE_TIME_NAME.test(column.name) && column.type === 'timestamptz' && column.primaryKey !== true && !column.listType;
