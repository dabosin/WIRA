import type { WorkflowDetail } from '@wira/contracts';
import type { EditorDocument, XYPosition } from '../editor/model/types';
import { DraftConflictError, type WorkflowRepository } from './workflow-repository';

export type SaveStatus = 'saved' | 'saving' | 'error' | 'conflict';

export interface DraftAutosaver {
  save(document: EditorDocument): void;
  /** Resolves once everything is saved; retries a failed save first. */
  flush(): Promise<void>;
  getStatus(): SaveStatus;
  subscribe(listener: () => void): () => void;
  hasUnsavedChanges(): boolean;
}

export interface DraftAutosaverOptions {
  repository: WorkflowRepository;
  workflowId: string;
  /** The document as the server stored it when the editor opened. */
  confirmed: EditorDocument;
  revision: number;
  onSaved?: (detail: WorkflowDetail) => void;
}

export class DraftAutosaveError extends Error {
  constructor(cause?: unknown) {
    super('The latest changes could not be saved', { cause });
    this.name = 'DraftAutosaveError';
  }
}

function changedPositions(
  from: Record<string, XYPosition>,
  to: Record<string, XYPosition>,
): Record<string, XYPosition> {
  const changed: Record<string, XYPosition> = {};
  for (const [id, position] of Object.entries(to)) {
    const previous = Object.hasOwn(from, id) ? from[id] : undefined;
    if (!previous || previous.x !== position.x || previous.y !== position.y) {
      changed[id] = position;
    }
  }
  return changed;
}

/**
 * Sends one request at a time. A document whose graph is the same object as the confirmed
 * one only moved nodes and is sent as a layout patch; anything else is a full draft save.
 */
export function createDraftAutosaver(options: DraftAutosaverOptions): DraftAutosaver {
  const { repository, workflowId, onSaved } = options;
  let confirmed = options.confirmed;
  let revision = options.revision;
  let pending: EditorDocument | null = null;
  let inFlight = false;
  let status: SaveStatus = 'saved';
  let lastError: unknown;
  const listeners = new Set<() => void>();
  let waiters: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];

  function setStatus(next: SaveStatus): void {
    if (next === status) return;
    status = next;
    for (const listener of listeners) listener();
  }

  function settleWaiters(): void {
    const settled = waiters;
    waiters = [];
    for (const waiter of settled) {
      if (status === 'saved') waiter.resolve();
      else
        waiter.reject(
          status === 'conflict' ? new DraftConflictError() : new DraftAutosaveError(lastError),
        );
    }
  }

  function isNoop(document: EditorDocument): boolean {
    return (
      document.graph === confirmed.graph &&
      Object.keys(changedPositions(confirmed.positions, document.positions)).length === 0
    );
  }

  async function send(document: EditorDocument): Promise<void> {
    if (document.graph === confirmed.graph) {
      const positions = changedPositions(confirmed.positions, document.positions);
      if (Object.keys(positions).length > 0) {
        await repository.patchLayout(workflowId, { positions });
      }
      confirmed = document;
    } else {
      const detail = await repository.saveDraft(workflowId, {
        graph: document.graph,
        layout: { positions: document.positions },
        baseRevision: revision,
      });
      revision = detail.draftRevision;
      confirmed = document;
      try {
        onSaved?.(detail);
      } catch {
        // onSaved only updates a cache; it must not turn a successful save into an error.
      }
    }
  }

  function pump(): void {
    if (inFlight || status === 'conflict') return;
    let document = pending;
    if (document && isNoop(document)) {
      pending = null;
      document = null;
    }
    if (!document) {
      setStatus('saved');
      settleWaiters();
      return;
    }
    pending = null;
    inFlight = true;
    setStatus('saving');
    send(document).then(
      () => {
        inFlight = false;
        pump();
      },
      (error: unknown) => {
        inFlight = false;
        pending ??= document;
        lastError = error;
        setStatus(error instanceof DraftConflictError ? 'conflict' : 'error');
        settleWaiters();
      },
    );
  }

  return {
    save(document) {
      // The newest document always wins. If it equals the confirmed one (for example after an
      // undo of a failed change), `pump` drops it without a request and the status is 'saved'.
      pending = document;
      pump();
    },

    flush() {
      if (status === 'conflict') return Promise.reject(new DraftConflictError());
      if (!inFlight && pending === null && status === 'saved') return Promise.resolve();
      const settled = new Promise<void>((resolve, reject) => waiters.push({ resolve, reject }));
      if (!inFlight) pump();
      return settled;
    },

    getStatus: () => status,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    hasUnsavedChanges: () => inFlight || pending !== null,
  };
}
