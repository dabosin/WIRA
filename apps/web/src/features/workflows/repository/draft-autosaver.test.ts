import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeWorkflowRepository } from '../../../test/fake-workflow-repository';
import { applyCommand } from '../editor/model/commands';
import { withFallbackPositions } from '../editor/model/fallback-layout';
import { doc, edge, node } from '../editor/model/test-fixtures';
import type { EditorDocument } from '../editor/model/types';
import {
  DraftAutosaveError,
  createDraftAutosaver,
  type DraftAutosaverOptions,
} from './draft-autosaver';
import { DraftConflictError } from './workflow-repository';

// trigger at {0, 0}, delay at {300, 0}
const base = doc(
  [node('trigger', 'manual-trigger'), node('delay', 'delay')],
  [edge('trigger', 'delay')],
);

function move(document: EditorDocument, nodeId: string, x: number, y: number): EditorDocument {
  return applyCommand(document, { type: 'moveNode', nodeId, position: { x, y } });
}

function addMerge(document: EditorDocument): EditorDocument {
  return applyCommand(
    document,
    { type: 'addNode', nodeType: 'merge', position: { x: 600, y: 120 } },
    () => 'm1',
  );
}

async function setup(
  confirmed: EditorDocument = base,
  timing: Partial<Pick<DraftAutosaverOptions, 'debounceMs' | 'maxWaitMs'>> = {},
) {
  const repository = createFakeWorkflowRepository();
  const created = await repository.create({
    name: 'Test',
    graph: confirmed.graph,
    layout: { positions: confirmed.positions },
  });
  const realSaveDraft = repository.saveDraft.bind(repository);
  const saveDraft = vi.spyOn(repository, 'saveDraft');
  const patchLayout = vi.spyOn(repository, 'patchLayout');
  const onSaved = vi.fn();
  const saver = createDraftAutosaver({
    repository,
    workflowId: created.id,
    confirmed,
    revision: created.draftRevision,
    onSaved,
    ...timing,
  });
  return {
    repository,
    workflowId: created.id,
    saver,
    saveDraft,
    patchLayout,
    realSaveDraft,
    onSaved,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  try {
    // No timer may outlive the saver's work.
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});

/** Lets the debounce elapse and the request settle. */
async function elapse(ms = 1000): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

describe('createDraftAutosaver', () => {
  it('patches only the positions a move changed', async () => {
    const { repository, workflowId, saver, saveDraft, patchLayout } = await setup();

    saver.save(move(base, 'delay', 600, 0));
    await saver.flush();

    expect(patchLayout).toHaveBeenCalledWith(workflowId, {
      positions: { delay: { x: 600, y: 0 } },
    });
    expect(saveDraft).not.toHaveBeenCalled();
    expect((await repository.get(workflowId))?.draftLayout.positions.delay).toEqual({
      x: 600,
      y: 0,
    });
  });

  it('sends nothing when the document equals the confirmed one', async () => {
    const { saver, saveDraft, patchLayout } = await setup();

    saver.save({ graph: base.graph, positions: { ...base.positions } });
    await saver.flush();

    expect(saveDraft).not.toHaveBeenCalled();
    expect(patchLayout).not.toHaveBeenCalled();
  });

  it('puts structural changes with the current revision and then the returned one', async () => {
    const { workflowId, saver, saveDraft, onSaved } = await setup();
    const added = addMerge(base);

    saver.save(added);
    await saver.flush();
    saver.save(applyCommand(added, { type: 'deleteNode', nodeId: 'merge-m1' }));
    await saver.flush();

    expect(saveDraft).toHaveBeenNthCalledWith(1, workflowId, {
      graph: added.graph,
      layout: { positions: added.positions },
      baseRevision: 0,
    });
    expect(saveDraft).toHaveBeenNthCalledWith(
      2,
      workflowId,
      expect.objectContaining({ baseRevision: 1 }),
    );
    expect(onSaved).toHaveBeenCalledTimes(2);
  });

  it('patches when a move is undone and puts when an add is undone', async () => {
    const { workflowId, saver, saveDraft, patchLayout } = await setup();

    saver.save(move(base, 'delay', 600, 0));
    await saver.flush();
    saver.save(base);
    await saver.flush();
    expect(patchLayout).toHaveBeenLastCalledWith(workflowId, {
      positions: { delay: { x: 300, y: 0 } },
    });
    expect(saveDraft).not.toHaveBeenCalled();

    saver.save(addMerge(base));
    await saver.flush();
    saver.save(base);
    await saver.flush();
    expect(saveDraft).toHaveBeenCalledTimes(2);
  });

  it('puts the next change after a failed put, even when it is only a move', async () => {
    const { workflowId, saver, saveDraft, patchLayout } = await setup();
    saveDraft.mockRejectedValueOnce(new Error('offline'));
    const added = addMerge(base);

    saver.save(added);
    await elapse();
    expect(saver.getStatus()).toBe('error');
    const moved = move(added, 'merge-m1', 624, 120);
    saver.save(moved);
    await saver.flush();

    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft).toHaveBeenLastCalledWith(
      workflowId,
      expect.objectContaining({ graph: moved.graph }),
    );
    expect(patchLayout).not.toHaveBeenCalled();
  });

  it('collapses changes made during a request into one request with the newest document', async () => {
    const { workflowId, saver, saveDraft, patchLayout, realSaveDraft } = await setup();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    saveDraft.mockImplementationOnce(async (...args) => {
      await gate;
      return realSaveDraft(...args);
    });

    const first = addMerge(base);
    saver.save(first);
    await elapse();
    const second = move(first, 'merge-m1', 624, 120);
    saver.save(second);
    saver.save(move(second, 'merge-m1', 648, 120));
    expect(saver.hasUnsavedChanges()).toBe(true);
    release();
    await saver.flush();

    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(patchLayout).toHaveBeenCalledTimes(1);
    expect(patchLayout).toHaveBeenCalledWith(workflowId, {
      positions: { 'merge-m1': { x: 648, y: 120 } },
    });
    expect(saver.hasUnsavedChanges()).toBe(false);
  });

  it('stops saving after a conflict', async () => {
    const { repository, workflowId, saver, saveDraft, patchLayout } = await setup();
    repository.saveFromElsewhere(workflowId, base.graph);
    const added = addMerge(base);

    saver.save(added);
    await elapse();
    expect(saver.getStatus()).toBe('conflict');
    saver.save(move(added, 'merge-m1', 624, 120));

    await expect(saver.flush()).rejects.toBeInstanceOf(DraftConflictError);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(patchLayout).not.toHaveBeenCalled();
  });

  it('retries a failed save when flushed', async () => {
    const { saver, saveDraft } = await setup();
    saveDraft.mockRejectedValueOnce(new Error('offline'));

    saver.save(addMerge(base));
    await elapse();
    expect(saver.getStatus()).toBe('error');
    await saver.flush();

    expect(saver.getStatus()).toBe('saved');
    expect(saveDraft).toHaveBeenCalledTimes(2);
  });

  it('rejects a flush whose retry fails', async () => {
    const { saver, saveDraft } = await setup();
    saveDraft
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'));

    saver.save(addMerge(base));
    await elapse();
    expect(saver.getStatus()).toBe('error');

    const failure = await saver.flush().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(DraftAutosaveError);
    expect((failure as DraftAutosaveError).cause).toBeInstanceOf(Error);
    expect(((failure as DraftAutosaveError).cause as Error).message).toBe('offline');
  });

  it('does not change status or notify for a no-op save', async () => {
    const { saver, saveDraft, patchLayout } = await setup();
    const statuses: string[] = [];
    saver.subscribe(() => statuses.push(saver.getStatus()));

    saver.save({ graph: base.graph, positions: { ...base.positions } });

    expect(statuses).toEqual([]);
    expect(saver.getStatus()).toBe('saved');
    expect(saver.hasUnsavedChanges()).toBe(false);
    expect(saveDraft).not.toHaveBeenCalled();
    expect(patchLayout).not.toHaveBeenCalled();
  });

  it('drops a failed change once the editor is back at the confirmed document', async () => {
    const { repository, workflowId, saver, saveDraft } = await setup();
    saveDraft.mockRejectedValueOnce(new Error('offline'));
    saver.save(addMerge(base));
    await elapse();
    expect(saver.getStatus()).toBe('error');

    // Undo of the failed add: the editor and the server agree again.
    saver.save({ graph: base.graph, positions: { ...base.positions } });
    await saver.flush();

    expect(saver.getStatus()).toBe('saved');
    expect(saver.hasUnsavedChanges()).toBe(false);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect((await repository.get(workflowId))?.draftGraph).toEqual(base.graph);
  });

  it('keeps a newer document pending when the in-flight request fails', async () => {
    const { workflowId, saver, saveDraft } = await setup();
    let fail!: (error: Error) => void;
    saveDraft.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );
    const first = addMerge(base);
    saver.save(first);
    await elapse();
    const newer = move(first, 'merge-m1', 624, 120);
    saver.save(newer);
    fail(new Error('offline'));
    await elapse();
    expect(saver.getStatus()).toBe('error');

    expect(saver.hasUnsavedChanges()).toBe(true);
    await saver.flush();

    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft).toHaveBeenLastCalledWith(
      workflowId,
      expect.objectContaining({ graph: newer.graph }),
    );
  });

  it('resolves two concurrent flushes', async () => {
    const { saver } = await setup();
    saver.save(addMerge(base));
    await expect(Promise.all([saver.flush(), saver.flush()])).resolves.toEqual([
      undefined,
      undefined,
    ]);
    expect(saver.getStatus()).toBe('saved');
  });

  it('rejects a waiting flush with a conflict', async () => {
    const { repository, workflowId, saver } = await setup();
    repository.saveFromElsewhere(workflowId, base.graph);
    saver.save(addMerge(base));
    const flushed = saver.flush();
    await expect(flushed).rejects.toBeInstanceOf(DraftConflictError);
  });

  it('passes the returned detail to onSaved', async () => {
    const { saver, onSaved } = await setup();
    saver.save(addMerge(base));
    await saver.flush();
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ draftRevision: 1 }));
  });

  it('stays saved when onSaved throws', async () => {
    const { saver, onSaved } = await setup();
    onSaved.mockImplementation(() => {
      throw new Error('cache broke');
    });
    saver.save(addMerge(base));
    await saver.flush();
    expect(saver.getStatus()).toBe('saved');
  });

  it('notifies subscribers of status changes', async () => {
    const { saver } = await setup();
    const statuses: string[] = [];
    const unsubscribe = saver.subscribe(() => statuses.push(saver.getStatus()));

    saver.save(addMerge(base));
    await saver.flush();
    unsubscribe();

    expect(statuses).toEqual(['saving', 'saved']);
  });

  it('sends fallback positions with the first move when the server had none', async () => {
    const stored: EditorDocument = { graph: base.graph, positions: {} };
    const { workflowId, saver, patchLayout } = await setup(stored);
    const opened = withFallbackPositions(stored);

    saver.save(move(opened, 'delay', 648, 0));
    await saver.flush();

    expect(patchLayout).toHaveBeenCalledWith(workflowId, {
      positions: { trigger: opened.positions.trigger, delay: { x: 648, y: 0 } },
    });
  });

  describe('debounce', () => {
    it('sends one request with the newest document after a burst of saves', async () => {
      const { saver, saveDraft, patchLayout } = await setup();
      const added = addMerge(base);

      saver.save(added);
      await elapse(500);
      saver.save(move(added, 'merge-m1', 624, 120));
      await elapse(999);
      expect(saveDraft).not.toHaveBeenCalled();
      expect(patchLayout).not.toHaveBeenCalled();

      await elapse(1);
      expect(saveDraft).toHaveBeenCalledTimes(1);
      expect(saveDraft).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          layout: { positions: expect.objectContaining({ 'merge-m1': { x: 624, y: 120 } }) },
        }),
      );
      expect(saver.getStatus()).toBe('saved');
    });

    it('sends at maxWaitMs under a continuous stream of saves', async () => {
      const { saver, patchLayout } = await setup(base, { debounceMs: 1000, maxWaitMs: 5000 });

      // Saves at 0, 400, ... 4800 ms keep resetting the 1 s debounce.
      for (let i = 0; i < 12; i++) {
        saver.save(move(base, 'delay', 324 + i * 24, 0));
        await elapse(400);
      }
      expect(patchLayout).not.toHaveBeenCalled();

      saver.save(move(base, 'delay', 696, 0));
      await elapse(199);
      expect(patchLayout).not.toHaveBeenCalled();
      await elapse(1);
      expect(patchLayout).toHaveBeenCalledTimes(1);
      expect(patchLayout).toHaveBeenCalledWith(expect.any(String), {
        positions: { delay: { x: 696, y: 0 } },
      });
      expect(saver.getStatus()).toBe('saved');
    });

    it('starts a fresh maxWait window after a maxWait send', async () => {
      const { saver, patchLayout } = await setup(base, { debounceMs: 1000, maxWaitMs: 5000 });
      let x = 300;
      const keepSaving = async (until: number) => {
        for (let t = 0; t < until; t += 400) {
          saver.save(move(base, 'delay', (x += 24), 0));
          await elapse(400);
        }
      };

      // Saves at 0..4800 ms: the cap sends at 5000 ms.
      await keepSaving(5200);
      expect(patchLayout).toHaveBeenCalledTimes(1);

      // The next window starts with the first save after that send. Saves every 400 ms for 4.8 s
      // send nothing; the cap then fires 5 s after the window's first save.
      await keepSaving(4800);
      expect(patchLayout).toHaveBeenCalledTimes(1);
      saver.save(move(base, 'delay', (x += 24), 0));
      await elapse(199);
      expect(patchLayout).toHaveBeenCalledTimes(1);
      await elapse(1);
      expect(patchLayout).toHaveBeenCalledTimes(2);
    });

    it('flush sends at once and resolves after the server confirms', async () => {
      const { saver, saveDraft, realSaveDraft } = await setup();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      saveDraft.mockImplementationOnce(async (...args) => {
        await gate;
        return realSaveDraft(...args);
      });

      saver.save(addMerge(base));
      expect(saver.hasUnsavedChanges()).toBe(true);
      expect(saver.getStatus()).toBe('saving');
      await elapse(100);
      expect(saveDraft).not.toHaveBeenCalled();

      let resolved = false;
      const flushed = saver.flush().then(() => {
        resolved = true;
      });
      await elapse(0);
      expect(saveDraft).toHaveBeenCalledTimes(1);
      expect(resolved).toBe(false);
      expect(saver.hasUnsavedChanges()).toBe(true);

      release();
      await flushed;
      expect(saver.hasUnsavedChanges()).toBe(false);
      expect(saver.getStatus()).toBe('saved');
    });

    it('waits for the request in flight and then for the debounce again', async () => {
      const { saver, saveDraft, patchLayout, realSaveDraft } = await setup();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      saveDraft.mockImplementationOnce(async (...args) => {
        await gate;
        return realSaveDraft(...args);
      });
      const first = addMerge(base);
      saver.save(first);
      await elapse();
      expect(saveDraft).toHaveBeenCalledTimes(1);

      saver.save(move(first, 'merge-m1', 624, 120));
      await elapse(3000);
      expect(patchLayout).not.toHaveBeenCalled();

      release();
      await elapse(999);
      expect(patchLayout).not.toHaveBeenCalled();
      expect(saver.getStatus()).toBe('saving');
      await elapse(1);
      expect(patchLayout).toHaveBeenCalledTimes(1);
      expect(saver.getStatus()).toBe('saved');
    });

    it('settles as saved when the document returns to the confirmed one', async () => {
      const { saver, saveDraft, patchLayout } = await setup();

      saver.save(move(base, 'delay', 600, 0));
      expect(saver.getStatus()).toBe('saving');
      saver.save({ graph: base.graph, positions: { ...base.positions } });

      expect(saver.getStatus()).toBe('saved');
      expect(saver.hasUnsavedChanges()).toBe(false);
      await elapse(10_000);
      expect(saveDraft).not.toHaveBeenCalled();
      expect(patchLayout).not.toHaveBeenCalled();
    });

    it('settles as saved when an undo reaches the old document during a request', async () => {
      const { saver, saveDraft, patchLayout, realSaveDraft } = await setup();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      saveDraft.mockImplementationOnce(async (...args) => {
        await gate;
        return realSaveDraft(...args);
      });
      const added = addMerge(base);
      saver.save(added);
      await elapse();

      // Equal to the document confirmed before the request, but not to what the server will hold.
      saver.save({ graph: base.graph, positions: { ...base.positions } });
      release();
      await elapse(1000);

      expect(saveDraft).toHaveBeenCalledTimes(2);
      expect(patchLayout).not.toHaveBeenCalled();
      expect(saver.getStatus()).toBe('saved');
    });

    it('flush during an in-flight request sends the newest pending document at once', async () => {
      const { saver, saveDraft, patchLayout, realSaveDraft } = await setup();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      saveDraft.mockImplementationOnce(async (...args) => {
        await gate;
        return realSaveDraft(...args);
      });
      const first = addMerge(base);
      saver.save(first);
      await elapse();
      saver.save(move(first, 'merge-m1', 624, 120));
      const flushed = saver.flush();

      release();
      await flushed;
      expect(patchLayout).toHaveBeenCalledTimes(1);
      expect(saver.getStatus()).toBe('saved');
    });

    it('arms the timer again for a save after a failed request', async () => {
      const { saver, saveDraft } = await setup();
      saveDraft.mockRejectedValueOnce(new Error('offline'));
      saver.save(addMerge(base));
      await elapse();
      expect(saver.getStatus()).toBe('error');

      saver.save(addMerge(base));
      expect(saver.getStatus()).toBe('saving');
      await elapse(999);
      expect(saveDraft).toHaveBeenCalledTimes(1);
      await elapse(1);
      expect(saveDraft).toHaveBeenCalledTimes(2);
      expect(saver.getStatus()).toBe('saved');
    });

    it('never arms a timer after a conflict', async () => {
      const { repository, workflowId, saver, saveDraft } = await setup();
      repository.saveFromElsewhere(workflowId, base.graph);
      const added = addMerge(base);
      saver.save(added);
      await elapse();
      expect(saver.getStatus()).toBe('conflict');

      saver.save(move(added, 'merge-m1', 624, 120));
      expect(vi.getTimerCount()).toBe(0);
      await elapse(10_000);
      expect(saveDraft).toHaveBeenCalledTimes(1);
      expect(saver.getStatus()).toBe('conflict');
    });
  });
});
