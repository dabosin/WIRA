import { uuid } from 'drizzle-orm/pg-core';
import { v7 as uuidv7 } from 'uuid';

export function newId(): string {
  return uuidv7();
}

export function idColumn() {
  return uuid('id').primaryKey().$defaultFn(newId);
}
