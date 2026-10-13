import type { JsonObject, RunError, RunEvent } from '@wira/contracts';
import { RunEvent as RunEventSchema } from '@wira/contracts';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import type { Database } from '../client';
import {
  runEvents,
  runs,
  steps,
  type RunEventRow,
  type RunRow,
  type StepRow,
} from '../schema/index';

export async function insertRun(
  db: Database,
  workspaceId: string,
  input: { workflowVersionId: string; triggerPayload: JsonObject },
): Promise<RunRow> {
  const [row] = await db
    .insert(runs)
    .values({
      workspaceId,
      workflowVersionId: input.workflowVersionId,
      triggerPayload: input.triggerPayload,
    })
    .returning();
  return row!;
}

export async function setRunHatchetId(
  db: Database,
  workspaceId: string,
  runId: string,
  hatchetRunId: string,
): Promise<RunRow | undefined> {
  const [row] = await db
    .update(runs)
    .set({ hatchetRunId, updatedAt: new Date() })
    .where(and(eq(runs.id, runId), eq(runs.workspaceId, workspaceId)))
    .returning();
  return row;
}

export async function markRunRunning(
  db: Database,
  workspaceId: string,
  runId: string,
): Promise<void> {
  await db
    .update(runs)
    .set({ status: 'running', startedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(runs.id, runId), eq(runs.workspaceId, workspaceId)));
}

export async function markRunFinished(
  db: Database,
  workspaceId: string,
  runId: string,
  outcome: 'succeeded' | 'failed',
  error: RunError | null,
): Promise<void> {
  await db
    .update(runs)
    .set({
      status: outcome,
      error,
      finishedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(runs.id, runId), eq(runs.workspaceId, workspaceId)));
}

export async function findRun(
  db: Database,
  workspaceId: string,
  runId: string,
): Promise<RunRow | undefined> {
  const rows = await db
    .select()
    .from(runs)
    .where(and(eq(runs.id, runId), eq(runs.workspaceId, workspaceId)))
    .limit(1);
  return rows[0];
}

export async function listSteps(
  db: Database,
  workspaceId: string,
  runId: string,
): Promise<StepRow[]> {
  return db
    .select()
    .from(steps)
    .where(and(eq(steps.runId, runId), eq(steps.workspaceId, workspaceId)))
    .orderBy(asc(steps.createdAt), asc(steps.id));
}

export async function upsertRunningStep(
  db: Database,
  workspaceId: string,
  input: {
    runId: string;
    nodeId: string;
    nodeType: string;
    nodeTypeVersion: number;
    input: JsonObject;
  },
): Promise<StepRow> {
  const startedAt = new Date();
  const [row] = await db
    .insert(steps)
    .values({
      workspaceId,
      runId: input.runId,
      nodeId: input.nodeId,
      nodeType: input.nodeType,
      nodeTypeVersion: input.nodeTypeVersion,
      status: 'running',
      attempt: 1,
      input: input.input,
      startedAt,
    })
    .onConflictDoUpdate({
      target: [steps.runId, steps.nodeId],
      set: {
        nodeType: input.nodeType,
        nodeTypeVersion: input.nodeTypeVersion,
        input: input.input,
        status: 'running',
        attempt: sql`${steps.attempt} + 1`,
        startedAt,
        error: null,
        output: null,
        finishedAt: null,
        updatedAt: new Date(),
      },
    })
    .returning();
  return row!;
}

export async function insertSkippedStep(
  db: Database,
  workspaceId: string,
  input: { runId: string; nodeId: string; nodeType: string; nodeTypeVersion: number },
): Promise<StepRow | undefined> {
  const [row] = await db
    .insert(steps)
    .values({
      workspaceId,
      runId: input.runId,
      nodeId: input.nodeId,
      nodeType: input.nodeType,
      nodeTypeVersion: input.nodeTypeVersion,
      status: 'skipped',
      attempt: 1,
      finishedAt: new Date(),
    })
    .onConflictDoNothing({ target: [steps.runId, steps.nodeId] })
    .returning();
  return row;
}

export async function finishStep(
  db: Database,
  workspaceId: string,
  stepId: string,
  result:
    { status: 'succeeded'; output: JsonObject } | { status: 'failed'; error: { message: string } },
): Promise<void> {
  const finishedAt = new Date();
  if (result.status === 'succeeded') {
    await db
      .update(steps)
      .set({
        status: 'succeeded',
        output: result.output,
        error: null,
        finishedAt,
        updatedAt: finishedAt,
      })
      .where(and(eq(steps.id, stepId), eq(steps.workspaceId, workspaceId)));
    return;
  }

  await db
    .update(steps)
    .set({
      status: 'failed',
      error: result.error,
      output: null,
      finishedAt,
      updatedAt: finishedAt,
    })
    .where(and(eq(steps.id, stepId), eq(steps.workspaceId, workspaceId)));
}

export async function appendRunEvent(
  db: Database,
  workspaceId: string,
  input: { runId: string; stepId: string | null; payload: Omit<RunEvent, 'seq'> },
): Promise<RunEventRow | undefined> {
  return db.transaction(async (tx) => {
    const [run] = await tx
      .update(runs)
      .set({ lastEventSeq: sql`${runs.lastEventSeq} + 1`, updatedAt: new Date() })
      .where(and(eq(runs.id, input.runId), eq(runs.workspaceId, workspaceId)))
      .returning({ seq: runs.lastEventSeq });
    if (!run) return undefined;

    const payload = RunEventSchema.parse({ ...input.payload, seq: run.seq });
    const [event] = await tx
      .insert(runEvents)
      .values({
        workspaceId,
        runId: input.runId,
        stepId: input.stepId,
        seq: run.seq,
        type: payload.type,
        payload,
      })
      .returning();
    return event;
  });
}

export async function listRunEvents(
  db: Database,
  workspaceId: string,
  runId: string,
  afterSeq: number,
): Promise<RunEventRow[]> {
  return db
    .select()
    .from(runEvents)
    .where(
      and(
        eq(runEvents.runId, runId),
        eq(runEvents.workspaceId, workspaceId),
        gt(runEvents.seq, afterSeq),
      ),
    )
    .orderBy(asc(runEvents.seq));
}
