import type { WorkflowGraph } from '@wira/contracts';
import { index, integer, jsonb, pgTable, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { idColumn } from './id';
import { workspaces } from './workspaces';
import { workflows } from './workflows';

export const workflowVersions = pgTable(
  'workflow_versions',
  {
    id: idColumn(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    workflowId: uuid('workflow_id')
      .notNull()
      .references(() => workflows.id),
    version: integer('version').notNull(),
    graph: jsonb('graph').$type<WorkflowGraph>().notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('workflow_versions_workspace_id_idx').on(table.workspaceId),
    uniqueIndex('workflow_versions_workflow_id_version_idx').on(table.workflowId, table.version),
  ],
);

export type WorkflowVersionRow = typeof workflowVersions.$inferSelect;
