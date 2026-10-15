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
  /** Quiet time after the last `save` before a request is sent. Default 1000. */
  debounceMs?: number;
  /** Longest a change waits, counted from the first unsaved one. Default 5000. */
  maxWaitMs?: number;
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
 * Debounces saves (trailing `debounceMs`, capped by `maxWaitMs`) and sends one request at a time;
 * `flush` sends at once. A document whose graph is the same object as the confirmed
 * one only moved nodes and is sent as a layout patch; anything else is a full draft save.
 */
export function createDraftAutosaver(options: DraftAutosaverOptions): DraftAutosaver {
  const { repository, workflowId, onSaved, debounceMs = 1000, maxWaitMs = 5000 } = options;
  let confirmed = options.confirmed;
  let revision = options.revision;
  let pending: EditorDocument | null = null;
  let inFlight = false;
  let status: SaveStatus = 'saved';
  let lastError: unknown;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let firstUnsavedAt: number | null = null;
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

  function disarm(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  /**
   * Decides what happens to `pending`: nothing while a request is in flight (its completion calls
   * this again), an immediate send when a flush is waiting or there is nothing left to wait for,
   * otherwise a debounced send.
   */
  function schedule(): void {
    if (status === 'conflict') {
      disarm();
      return;
    }
    if (inFlight) {
      if (pending !== null) setStatus('saving');
      return;
    }
    if (pending !== null && isNoop(pending)) pending = null;
    if (pending === null || waiters.length > 0) {
      pump();
      return;
    }
    setStatus('saving');
    const now = performance.now();
    firstUnsavedAt ??= now;
    disarm();
    timer = setTimeout(
      () => {
        timer = null;
        pump();
      },
      Math.min(debounceMs, Math.max(0, firstUnsavedAt + maxWaitMs - now)),
    );
  }

  function pump(): void {
    disarm();
    firstUnsavedAt = null;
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
        schedule();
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
      schedule();
    },

    flush() {
      if (status === 'conflict') return Promise.reject(new DraftConflictError());
      if (!inFlight && pending === null && status === 'saved') return Promise.resolve();
      const settled = new Promise<void>((resolve, reject) => waiters.push({ resolve, reject }));
      schedule();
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
