import type { WorkflowGraph, WorkflowLayout } from '@wira/contracts';
import { index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { idColumn } from './id';
import { workspaces } from './workspaces';

export const workflows = pgTable(
  'workflows',
  {
    id: idColumn(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    name: text('name').notNull(),
    draftGraph: jsonb('draft_graph').$type<WorkflowGraph>().notNull(),
    draftLayout: jsonb('draft_layout').$type<WorkflowLayout>().notNull(),
    draftRevision: integer('draft_revision').notNull().default(0),
    latestVersion: integer('latest_version').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('workflows_workspace_id_idx').on(table.workspaceId)],
);

export type WorkflowRow = typeof workflows.$inferSelect;
