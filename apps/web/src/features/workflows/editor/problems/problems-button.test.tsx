// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mockReactFlow } from '../../../../test/react-flow-mock';
import { NodeDetailsPanel } from '../details/node-details-panel';
import { doc, edge, node } from '../model/test-fixtures';
import type { EditorStore } from '../store/editor-store';
import { EditorStoreProvider, useEditorStoreApi } from '../store/editor-store-context';
import { ProblemsButton } from './problems-button';

// Radix positions the popover with a ResizeObserver; the React Flow mock installs one.
beforeAll(mockReactFlow);
afterEach(cleanup);

function StoreProbe({ onStore }: { onStore: (store: EditorStore) => void }) {
  const store = useEditorStoreApi();
  useEffect(() => onStore(store), [onStore, store]);
  return null;
}

function renderButton(graph: ReturnType<typeof doc>) {
  let store: EditorStore | undefined;
  render(
    <EditorStoreProvider initial={{ id: 'workflow-1', ...graph }} deps={{ save: vi.fn() }}>
      <ProblemsButton />
      <NodeDetailsPanel />
      <StoreProbe
        onStore={(value) => {
          store = value;
        }}
      />
    </EditorStoreProvider>,
  );
  return (): EditorStore => {
    if (!store) throw new Error('store probe has not run');
    return store;
  };
}

const missingAmount = () =>
  doc(
    [
      node('trigger', 'manual-trigger'),
      { ...node('wait', 'delay'), parameters: { unit: 'seconds' } },
    ],
    [edge('trigger', 'wait')],
  );

describe('ProblemsButton', () => {
  it('shows a calm state when there is nothing to fix', () => {
    renderButton(doc([node('trigger', 'manual-trigger')], []));
    expect(screen.getByRole('button', { name: 'No problems' })).toBeTruthy();
  });

  it('counts warnings and errors in its label', () => {
    renderButton(missingAmount());
    expect(screen.getByRole('button', { name: 'Problems: 1 warning' })).toBeTruthy();
  });

  it('lists problems and, for a parameter, selects the node and focuses its field', async () => {
    const getStore = renderButton(missingAmount());

    fireEvent.click(screen.getByRole('button', { name: 'Problems: 1 warning' }));
    expect(await screen.findByRole('heading', { name: 'Problems' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Delay › Amount is required/ }));

    const { ui } = getStore().getState();
    expect(ui.selectedNodeId).toBe('wait');
    expect(ui.pulse?.nodeId).toBe('wait');
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Problems' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Amount')));
  });

  it('moves focus to the field, not back to the trigger, after a row click', async () => {
    renderButton(missingAmount());
    fireEvent.click(screen.getByRole('button', { name: 'Problems: 1 warning' }));
    fireEvent.click(await screen.findByRole('button', { name: /Delay › Amount is required/ }));

    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Amount')));
    expect(document.activeElement).not.toBe(
      screen.getByRole('button', { name: 'Problems: 1 warning' }),
    );
  });

  it('gives focus back to the trigger when Escape closes the list', async () => {
    renderButton(missingAmount());
    const trigger = screen.getByRole('button', { name: 'Problems: 1 warning' });
    fireEvent.click(trigger);
    await screen.findByRole('heading', { name: 'Problems' });

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Problems' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('still restores focus on Escape after an earlier row click closed the list', async () => {
    const getStore = renderButton(missingAmount());
    const trigger = screen.getByRole('button', { name: 'Problems: 1 warning' });
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('button', { name: /Delay › Amount is required/ }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Problems' })).toBeNull());

    act(() => getStore().getState().openProblems());
    await screen.findByRole('heading', { name: 'Problems' });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Problems' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('names the trigger with singular, plural and mixed counts', () => {
    const errorOnly = doc(
      [node('trigger', 'manual-trigger'), node('odd', 'mystery')],
      [edge('trigger', 'odd')],
    );
    renderButton(errorOnly);
    expect(screen.getByRole('button', { name: 'Problems: 1 error' })).toBeTruthy();
    cleanup();

    renderButton(
      doc(
        [
          node('trigger', 'manual-trigger'),
          node('odd', 'mystery'),
          node('odd2', 'mystery'),
          { ...node('wait', 'delay'), parameters: { unit: 'seconds' } },
        ],
        [edge('trigger', 'odd'), edge('trigger', 'odd2'), edge('trigger', 'wait')],
      ),
    );
    expect(screen.getByRole('button', { name: 'Problems: 2 errors, 1 warning' })).toBeTruthy();
  });

  it('tells screen readers the severity of each row', async () => {
    renderButton(
      doc(
        [
          node('trigger', 'manual-trigger'),
          { ...node('wait', 'delay'), parameters: { unit: 'seconds' } },
          node('odd', 'mystery'),
        ],
        [edge('trigger', 'wait'), edge('trigger', 'odd')],
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Problems:/ }));
    expect(await screen.findByRole('button', { name: /^Error: Unknown node type/ })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /^Warning: Delay › Amount is required/ }),
    ).toBeTruthy();
  });

  it('only centres the node for a problem that is not a parameter', async () => {
    const getStore = renderButton(
      doc([node('trigger', 'manual-trigger'), node('stray', 'merge')], []),
    );

    fireEvent.click(screen.getByRole('button', { name: /^Problems:/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: /Merge is not connected to the trigger/ }),
    );

    expect(getStore().getState().ui.selectedNodeId).toBeNull();
    expect(getStore().getState().ui.focus?.nodeId).toBe('stray');
  });

  it('centres the source node for a problem on an edge, without selecting it', async () => {
    const getStore = renderButton(
      doc(
        [node('trigger', 'manual-trigger'), node('wait', 'delay')],
        [edge('trigger', 'wait', 'bogus')],
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: /^Problems:/ }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: /A connection leaves .* from an output it does not have/,
      }),
    );

    const { ui } = getStore().getState();
    expect(ui.selectedNodeId).toBeNull();
    expect(ui.focus?.nodeId).toBe('trigger');
    expect(ui.pulse?.nodeId).toBe('trigger');
    expect(screen.queryByRole('complementary', { name: 'Node details' })).toBeNull();
  });

  it('keeps an unapplied draft when a problem on the open node is clicked', async () => {
    const getStore = renderButton(missingAmount());
    act(() => getStore().getState().focusNode('wait', { select: true }));
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '5' } });
    expect(screen.getByRole('status').textContent).toBe('Unapplied changes');

    fireEvent.click(screen.getByRole('button', { name: /^Problems:/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Delay › Amount is required/ }));

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Problems' })).toBeNull());
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('5');
    expect(screen.getByRole('status').textContent).toBe('Unapplied changes');
  });

  it('lists errors before warnings', async () => {
    renderButton(
      doc(
        [
          node('trigger', 'manual-trigger'),
          { ...node('wait', 'delay'), parameters: { unit: 'seconds' } },
          node('odd', 'mystery'),
        ],
        [edge('trigger', 'wait'), edge('trigger', 'odd')],
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /^Problems:/ }));
    await screen.findByRole('heading', { name: 'Problems' });

    const rows = screen.getAllByRole('listitem').map((item) => item.textContent ?? '');
    // The unknown node type is an error, the missing amount a warning.
    expect(rows[0]).toMatch(/Unknown node type mystery/);
    expect(rows[1]).toMatch(/Amount is required/);
  });

  it('does not make a problem about the whole workflow clickable', async () => {
    renderButton(doc([], []));
    fireEvent.click(screen.getByRole('button', { name: /^Problems:/ }));

    const row = await screen.findByText('The workflow needs exactly one trigger');
    expect(row.closest('button')).toBeNull();
  });

  it('opens when the store asks for it', async () => {
    const getStore = renderButton(missingAmount());
    act(() => getStore().getState().openProblems());
    expect(await screen.findByRole('heading', { name: 'Problems' })).toBeTruthy();
  });
});
