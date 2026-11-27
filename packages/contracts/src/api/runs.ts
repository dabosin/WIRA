import { z } from 'zod';
import { JsonObject } from '../json';
import { RunStatus, StepStatus } from '../runs/status';

export const MAX_TRIGGER_PAYLOAD_BYTES = 256 * 1024;

export const StartRunRequest = z.object({ triggerPayload: JsonObject });
export type StartRunRequest = z.infer<typeof StartRunRequest>;

export const StepView = z.object({
  id: z.uuid(),
  nodeId: z.string(),
  nodeType: z.string(),
  nodeTypeVersion: z.number().int().positive(),
  status: StepStatus,
  attempt: z.number().int().positive(),
  input: JsonObject.nullable(),
  output: JsonObject.nullable(),
  error: z.object({ message: z.string() }).nullable(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
});
export type StepView = z.infer<typeof StepView>;

export const RunView = z.object({
  id: z.uuid(),
  workflowVersionId: z.uuid(),
  status: RunStatus,
  triggerPayload: JsonObject,
  error: z.object({ message: z.string() }).nullable(),
  hatchetRunId: z.string().nullable(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  steps: z.array(StepView),
});
export type RunView = z.infer<typeof RunView>;

export const RunEventsQuery = z.object({
  after: z.coerce.number().int().nonnegative().optional(),
});
export type RunEventsQuery = z.infer<typeof RunEventsQuery>;

export const RunEventView = z.object({
  id: z.uuid(),
  runId: z.uuid(),
  stepId: z.uuid().nullable(),
  seq: z.number().int().positive(),
  type: z.string(),
  payload: JsonObject,
  createdAt: z.iso.datetime(),
});
export type RunEventView = z.infer<typeof RunEventView>;

export const RunEventList = z.array(RunEventView);

export const RUN_LIST_DEFAULT_LIMIT = 20;
export const RUN_LIST_MAX_LIMIT = 50;

export const RunListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(RUN_LIST_MAX_LIMIT).default(RUN_LIST_DEFAULT_LIMIT),
  before: z.string().min(1).max(200).optional(),
});
export type RunListQuery = z.infer<typeof RunListQuery>;

export const RunSummary = z.object({
  id: z.uuid(),
  workflowVersionId: z.uuid(),
  versionKind: z.enum(['test', 'published']),
  version: z.number().int().positive().nullable(),
  status: RunStatus,
  error: z.object({ message: z.string() }).nullable(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type RunSummary = z.infer<typeof RunSummary>;

export const RunSummaryPage = z.object({
  items: z.array(RunSummary),
  nextCursor: z.string().nullable(),
});
export type RunSummaryPage = z.infer<typeof RunSummaryPage>;

export const IdParams = z.object({ id: z.uuid() });
