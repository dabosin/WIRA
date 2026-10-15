import { toast } from 'sonner';
import { ApiError } from '../../../api';
import { DraftAutosaveError } from '../repository/draft-autosaver';
import { DraftConflictError, InvalidGraphApiError } from '../repository/workflow-repository';
import { describeIssue } from './model/issues';
import type { EditorDocument } from './model/types';

export type HeaderAction = 'publish' | 'run';

const MAX_LISTED_ISSUES = 5;

export function describeActionError(
  action: HeaderAction,
  error: unknown,
  document?: EditorDocument,
): { title: string; description?: string } {
  const title = action === 'publish' ? "Can't publish" : "Can't run";
  if (error instanceof InvalidGraphApiError) {
    const listed = error.issues
      .slice(0, MAX_LISTED_ISSUES)
      .map((issue) => (document ? describeIssue(issue, document) : issue.message));
    const rest = error.issues.length - listed.length;
    return {
      title,
      description: [...listed, ...(rest > 0 ? [`and ${rest} more`] : [])].join('\n'),
    };
  }
  if (error instanceof DraftAutosaveError) {
    return {
      title: `Save the workflow before ${action === 'publish' ? 'publishing' : 'running'}`,
      description: error.message,
    };
  }
  if (error instanceof DraftConflictError) return { title: 'Changed elsewhere' };
  if (action === 'run' && error instanceof ApiError && error.status === 503) {
    return { title: "Couldn't start the run. Is the worker running?" };
  }
  return { title, description: error instanceof Error ? error.message : String(error) };
}

export function showActionError(
  action: HeaderAction,
  error: unknown,
  document?: EditorDocument,
): void {
  const { title, description } = describeActionError(action, error, document);
  toast.error(title, {
    description: description && <span className="whitespace-pre-line">{description}</span>,
  });
}
