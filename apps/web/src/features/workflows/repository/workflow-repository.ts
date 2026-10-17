import type {
  CreateWorkflowInput,
  GraphIssue,
  PatchLayoutInput,
  PublishedVersionDetail,
  RunSummaryPage,
  RunView,
  SaveDraftInput,
  StartRunRequest,
  WorkflowDetail,
  WorkflowSummary,
} from '@wira/contracts';

export interface WorkflowRepository {
  list(): Promise<WorkflowSummary[]>;
  get(id: string): Promise<WorkflowDetail | null>;
  create(input: CreateWorkflowInput): Promise<WorkflowDetail>;
  saveDraft(id: string, input: SaveDraftInput): Promise<WorkflowDetail>;
  patchLayout(id: string, input: PatchLayoutInput): Promise<void>;
  publish(id: string): Promise<PublishedVersionDetail>;
  startTestRun(id: string, input: StartRunRequest): Promise<RunView>;
  getRun(id: string): Promise<RunView>;
  listRuns(workflowId: string, options?: { before?: string }): Promise<RunSummaryPage>;
}

export class DraftConflictError extends Error {
  constructor() {
    super('The workflow was changed elsewhere');
    this.name = 'DraftConflictError';
  }
}

export class InvalidGraphApiError extends Error {
  constructor(readonly issues: GraphIssue[]) {
    super('The workflow graph is invalid');
    this.name = 'InvalidGraphApiError';
  }
}
