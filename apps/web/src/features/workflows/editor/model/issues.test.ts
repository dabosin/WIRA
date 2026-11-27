import { describe, expect, it } from 'vitest';
import { editorIssues, fieldMessage, isParameterIssue, issueTarget, severityOf } from './issues';
import { doc, edge, node } from './test-fixtures';

const trigger = node('trigger', 'manual-trigger');
const waitWith = (parameters: Record<string, unknown>, name?: string) => ({
  ...node('wait', 'delay'),
  parameters: parameters as ReturnType<typeof node>['parameters'],
  ...(name ? { name } : {}),
});

describe('severityOf', () => {
  it('treats unreachable and missing parameters as warnings', () => {
    expect(severityOf('unreachable')).toBe('warning');
    expect(severityOf('missing_parameter')).toBe('warning');
    expect(severityOf('invalid_parameters')).toBe('error');
    expect(severityOf('invalid_pointer')).toBe('error');
    expect(severityOf('trigger_count')).toBe('error');
  });

  it('knows which codes belong to a parameter form', () => {
    expect(isParameterIssue({ code: 'missing_parameter', message: '' })).toBe(true);
    expect(isParameterIssue({ code: 'unreachable', message: '' })).toBe(false);
  });
});

describe('pointer_may_not_run', () => {
  it('is an error on the field', () => {
    expect(severityOf('pointer_may_not_run')).toBe('error');
    expect(isParameterIssue({ code: 'pointer_may_not_run', message: '' })).toBe(true);
    expect(fieldMessage({ code: 'pointer_may_not_run', message: '' })).toBe(
      'Points at a step that may not have run',
    );
  });
});

describe('editorIssues', () => {
  it('describes a missing parameter with the node and field names', () => {
    const [issue] = editorIssues(
      doc([trigger, waitWith({ unit: 'seconds' })], [edge('trigger', 'wait')]),
    );
    expect(issue).toMatchObject({
      code: 'missing_parameter',
      severity: 'warning',
      text: 'Delay › Amount is required',
      nodeId: 'wait',
      path: ['amount'],
    });
  });

  it('uses the node name when there is one', () => {
    const [issue] = editorIssues(
      doc([trigger, waitWith({ unit: 'seconds' }, 'Cool off')], [edge('trigger', 'wait')]),
    );
    expect(issue?.text).toBe('Cool off › Amount is required');
  });

  it('names rules by number and describes a pointer to a missing node', () => {
    const condition = {
      ...node('check', 'condition'),
      parameters: { combinator: 'all', rules: [{ pointer: '/ghost/x', operator: 'exists' }] },
    };
    const [issue] = editorIssues(doc([trigger, condition], [edge('trigger', 'check')]));
    expect(issue).toMatchObject({
      code: 'invalid_pointer',
      severity: 'error',
      text: 'Condition › Rule 1 › Field points at a node that is not upstream',
    });
  });

  it('describes an empty rule list and a wrong value', () => {
    const empty = editorIssues(
      doc(
        [trigger, { ...node('check', 'condition'), parameters: { combinator: 'all', rules: [] } }],
        [edge('trigger', 'check')],
      ),
    );
    expect(empty[0]?.text).toBe('Condition › Rules: add at least one');
    const wrong = editorIssues(
      doc([trigger, waitWith({ amount: 0, unit: 'seconds' })], [edge('trigger', 'wait')]),
    );
    expect(wrong[0]?.text).toMatch(/^Delay › Amount: /);
    expect(wrong[0]?.severity).toBe('error');
  });

  it('describes graph and node level problems', () => {
    expect(editorIssues(doc([], []))[0]?.text).toBe('The workflow needs exactly one trigger');
    const orphan = editorIssues(
      doc([trigger, { ...node('copy', 'transform'), parameters: { fields: {} } }]),
    );
    expect(orphan.map((issue) => issue.text)).toEqual([
      'Transform is not connected to the trigger',
    ]);
    expect(orphan[0]?.severity).toBe('warning');
  });

  it('lists errors before warnings, then top to bottom', () => {
    const issues = editorIssues(
      doc(
        [
          trigger,
          { ...waitWith({ unit: 'seconds' }), id: 'low' },
          { ...waitWith({ unit: 'seconds' }), id: 'high' },
          { ...waitWith({ amount: 0, unit: 'seconds' }), id: 'bad' },
        ],
        [edge('trigger', 'low'), edge('trigger', 'high'), edge('trigger', 'bad')],
        { low: { x: 300, y: 200 }, high: { x: 300, y: 0 }, bad: { x: 300, y: 400 } },
      ),
    );
    expect(issues.map((issue) => [issue.severity, issue.nodeId])).toEqual([
      ['error', 'bad'],
      ['warning', 'high'],
      ['warning', 'low'],
    ]);
  });
});

describe('fieldMessage', () => {
  it('shortens messages for display under a field', () => {
    expect(fieldMessage({ code: 'missing_parameter', message: 'Required' })).toBe('Required');
    expect(fieldMessage({ code: 'missing_parameter', message: 'Add at least one' })).toBe(
      'Add at least one',
    );
    expect(fieldMessage({ code: 'invalid_pointer', message: 'x' })).toBe(
      'Points at a node that is not upstream',
    );
    expect(fieldMessage({ code: 'invalid_parameters', message: 'Too small' })).toBe('Too small');
  });
});

describe('issueTarget', () => {
  const document = doc([trigger, waitWith({ unit: 'seconds' })], [edge('trigger', 'wait')]);

  it('opens the form for parameter issues and only focuses other node issues', () => {
    expect(
      issueTarget(
        { code: 'missing_parameter', message: '', nodeId: 'wait', path: ['amount'] },
        document,
      ),
    ).toEqual({
      nodeId: 'wait',
      select: true,
      field: ['amount'],
    });
    expect(issueTarget({ code: 'unreachable', message: '', nodeId: 'wait' }, document)).toEqual({
      nodeId: 'wait',
      select: false,
    });
  });

  it('focuses the source node of an edge issue and ignores graph issues', () => {
    expect(
      issueTarget({ code: 'invalid_handle', message: '', edgeId: 'trigger->wait' }, document),
    ).toEqual({ nodeId: 'trigger', select: false });
    expect(issueTarget({ code: 'trigger_count', message: '' }, document)).toBeNull();
  });
});
