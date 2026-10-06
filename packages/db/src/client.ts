import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema/index';

export type Database = PostgresJsDatabase<typeof schema>;

export interface DbConnection {
  db: Database;
  close: () => Promise<void>;
}

export function createDb(url: string): DbConnection {
  const client = postgres(url, { max: 10 });
  const db = drizzle({ client, schema });
  return { db, close: () => client.end() };
}
