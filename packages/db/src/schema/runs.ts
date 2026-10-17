import type { JsonObject, RunError } from '@wira/contracts';
import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { idColumn } from './id';
import { workspaces } from './workspaces';
import { workflowVersions } from './workflow-versions';

export const runs = pgTable(
  'runs',
  {
    id: idColumn(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    workflowVersionId: uuid('workflow_version_id')
      .notNull()
      .references(() => workflowVersions.id),
    status: text('status').notNull().default('queued'),
    triggerPayload: jsonb('trigger_payload').$type<JsonObject>().notNull(),
    hatchetRunId: text('hatchet_run_id'),
    error: jsonb('error').$type<RunError | null>(),
    lastEventSeq: integer('last_event_seq').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('runs_workspace_id_idx').on(table.workspaceId),
    index('runs_workflow_version_id_idx').on(table.workflowVersionId),
  ],
);

export type RunRow = typeof runs.$inferSelect;
