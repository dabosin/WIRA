import {
  InvalidGraphResponse,
  PublishedVersionDetail,
  RunSummaryPage,
  RunView,
  WorkflowDetail,
  WorkflowList,
} from '@wira/contracts';
import { ApiError, requestJson, requestVoid } from '../../../api';
import {
  DraftConflictError,
  InvalidGraphApiError,
  type WorkflowRepository,
} from './workflow-repository';

const RUNS_PAGE_SIZE = 20;

async function withGraphIssues<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) {
      const parsed = InvalidGraphResponse.safeParse(error.body);
      if (parsed.success) throw new InvalidGraphApiError(parsed.data.issues);
    }
    throw error;
  }
}

export function createApiWorkflowRepository(): WorkflowRepository {
  return {
    list: () => requestJson('GET', '/workflows', WorkflowList),

    async get(id) {
      try {
        return await requestJson('GET', `/workflows/${id}`, WorkflowDetail);
      } catch (error) {
        // 400 is an id that is not a UUID.
        if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
          return null;
        }
        throw error;
      }
    },

    create: (input) => requestJson('POST', '/workflows', WorkflowDetail, input),

    async saveDraft(id, input) {
      try {
        return await requestJson('PUT', `/workflows/${id}/draft`, WorkflowDetail, input);
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) throw new DraftConflictError();
        throw error;
      }
    },

    patchLayout: (id, input) => requestVoid('PATCH', `/workflows/${id}/layout`, input),

    publish: (id) =>
      withGraphIssues(() =>
        requestJson('POST', `/workflows/${id}/versions`, PublishedVersionDetail),
      ),

    startTestRun: (id, input) =>
      withGraphIssues(() => requestJson('POST', `/workflows/${id}/test-runs`, RunView, input)),

    getRun: (id) => requestJson('GET', `/runs/${id}`, RunView),

    listRuns: (workflowId, options) => {
      const query = new URLSearchParams({ limit: String(RUNS_PAGE_SIZE) });
      if (options?.before !== undefined) query.set('before', options.before);
      return requestJson('GET', `/workflows/${workflowId}/runs?${query}`, RunSummaryPage);
    },
  };
}
