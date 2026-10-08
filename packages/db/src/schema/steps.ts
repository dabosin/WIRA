import type { JsonObject } from '@wira/contracts';
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { idColumn } from './id';
import { workspaces } from './workspaces';
import { runs } from './runs';

type StepError = { message: string };

export const steps = pgTable(
  'steps',
  {
    id: idColumn(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id),
    nodeId: text('node_id').notNull(),
    nodeType: text('node_type').notNull(),
    nodeTypeVersion: integer('node_type_version').notNull(),
    status: text('status').notNull(),
    attempt: integer('attempt').notNull(),
    input: jsonb('input').$type<JsonObject>(),
    output: jsonb('output').$type<JsonObject>(),
    error: jsonb('error').$type<StepError>(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('steps_workspace_id_idx').on(table.workspaceId),
    uniqueIndex('steps_run_id_node_id_idx').on(table.runId, table.nodeId),
  ],
);

export type StepRow = typeof steps.$inferSelect;
