import type { WorkflowGraph, WorkflowLayout } from '@wira/contracts';
import { sql } from 'drizzle-orm';
import {
  check,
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
import { workflows } from './workflows';

export type WorkflowVersionKind = 'published' | 'test';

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
    kind: text('kind').$type<WorkflowVersionKind>().notNull(),
    version: integer('version'),
    graph: jsonb('graph').$type<WorkflowGraph>().notNull(),
    layout: jsonb('layout').$type<WorkflowLayout>().notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('workflow_versions_workspace_id_idx').on(table.workspaceId),
    uniqueIndex('workflow_versions_workflow_id_version_idx').on(table.workflowId, table.version),
    check(
      'workflow_versions_kind_check',
      sql`(kind = 'published' and version is not null and published_at is not null) or (kind = 'test' and version is null and published_at is null)`,
    ),
  ],
);

export type WorkflowVersionRow = typeof workflowVersions.$inferSelect;
