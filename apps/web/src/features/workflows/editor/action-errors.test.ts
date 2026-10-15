import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../api';
import { DraftAutosaveError } from '../repository/draft-autosaver';
import { DraftConflictError, InvalidGraphApiError } from '../repository/workflow-repository';
import { describeActionError } from './action-errors';
import { doc, edge, node } from './model/test-fixtures';

function issues(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    code: 'unknown_node',
    message: `issue ${index + 1}`,
  }));
}

describe('describeActionError', () => {
  it('uses the editor wording when the document is known', () => {
    const document = doc(
      [
        node('trigger', 'manual-trigger'),
        { ...node('wait', 'delay'), parameters: { unit: 'seconds' } },
      ],
      [edge('trigger', 'wait')],
    );
    const error = new InvalidGraphApiError([
      { code: 'missing_parameter', message: 'Required', nodeId: 'wait', path: ['amount'] },
    ]);

    expect(describeActionError('publish', error, document)).toEqual({
      title: "Can't publish",
      description: 'Delay › Amount is required',
    });
  });

  it('lists graph issues under the action title', () => {
    expect(describeActionError('publish', new InvalidGraphApiError(issues(2)))).toEqual({
      title: "Can't publish",
      description: 'issue 1\nissue 2',
    });
  });

  it('shows at most five issues and counts the rest', () => {
    expect(describeActionError('run', new InvalidGraphApiError(issues(7)))).toEqual({
      title: "Can't run",
      description: 'issue 1\nissue 2\nissue 3\nissue 4\nissue 5\nand 2 more',
    });
  });

  it('asks to save first when the flush failed', () => {
    const error = new DraftAutosaveError();
    expect(describeActionError('publish', error)).toEqual({
      title: 'Save the workflow before publishing',
      description: error.message,
    });
    expect(describeActionError('run', error).title).toBe('Save the workflow before running');
  });

  it('reports a conflict as changed elsewhere', () => {
    expect(describeActionError('publish', new DraftConflictError()).title).toBe(
      'Changed elsewhere',
    );
  });

  it('points at the worker when a run cannot start', () => {
    const error = new ApiError(503, { message: 'unavailable' }, 'POST failed with status 503');
    expect(describeActionError('run', error)).toEqual({
      title: "Couldn't start the run. Is the worker running?",
    });
  });

  it('falls back to the error message', () => {
    expect(describeActionError('publish', new Error('offline'))).toEqual({
      title: "Can't publish",
      description: 'offline',
    });
  });
});
