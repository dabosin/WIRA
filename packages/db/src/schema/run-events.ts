import type { RunEvent } from '@wira/contracts';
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
import { steps } from './steps';

export const runEvents = pgTable(
  'run_events',
  {
    id: idColumn(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id),
    stepId: uuid('step_id').references(() => steps.id),
    seq: integer('seq').notNull(),
    type: text('type').notNull(),
    payload: jsonb('payload').$type<RunEvent>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('run_events_workspace_id_idx').on(table.workspaceId),
    uniqueIndex('run_events_run_id_seq_idx').on(table.runId, table.seq),
  ],
);

export type RunEventRow = typeof runEvents.$inferSelect;
