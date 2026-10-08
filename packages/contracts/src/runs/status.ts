import { z } from 'zod';

export const RunStatus = z.enum(['queued', 'running', 'succeeded', 'failed']);
export type RunStatus = z.infer<typeof RunStatus>;

export const StepStatus = RunStatus;
export type StepStatus = RunStatus;
