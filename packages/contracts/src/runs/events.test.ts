import { describe, expect, it } from 'vitest';
import { RunEvent } from './events';
import { RunStatus, StepStatus } from './status';

describe('run event contracts', () => {
  it('parses a step.skipped event', () => {
    const event = {
      type: 'step.skipped',
      runId: '00000000-0000-4000-8000-000000000010',
      seq: 3,
      occurredAt: '2026-10-13T00:00:00.000Z',
      stepId: '00000000-0000-4000-8000-000000000020',
      nodeId: 'contact',
    };
    expect(RunEvent.parse(event)).toEqual(event);
  });

  it('allows skipped for steps but not for runs', () => {
    expect(StepStatus.safeParse('skipped').success).toBe(true);
    expect(RunStatus.safeParse('skipped').success).toBe(false);
  });
});
