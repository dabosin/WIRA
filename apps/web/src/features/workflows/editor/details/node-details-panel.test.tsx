// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { JsonObject } from '@wira/contracts';
import { setAtPath, type FieldPath, type ParameterField } from '@wira/core';
import { useCallback, useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { doc, edge, node } from '../model/test-fixtures';
import type { EditorStore } from '../store/editor-store';
import { EditorStoreProvider, useEditorStoreApi } from '../store/editor-store-context';
import { getNodePresentation } from '../catalog';
import { NodeDetailsPanel } from './node-details-panel';
import { FieldView } from './parameters/fields';
import { ParameterContext } from './parameters/parameter-context';

afterEach(cleanup);

function StoreProbe({ onStore }: { onStore: (store: EditorStore) => void }) {
  const store = useEditorStoreApi();
  useEffect(() => onStore(store), [onStore, store]);
  return null;
}

function renderPanel(graph: ReturnType<typeof doc>, selected: string) {
  let store: EditorStore | undefined;
  const save = vi.fn();
  render(
    <EditorStoreProvider initial={{ id: 'workflow-1', ...graph }} deps={{ save }}>
      <NodeDetailsPanel />
      <StoreProbe
        onStore={(value) => {
          store = value;
        }}
      />
    </EditorStoreProvider>,
  );
  const getStore = (): EditorStore => {
    if (!store) throw new Error('store probe has not run');
    return store;
  };
  act(() => getStore().getState().selectNode(selected));
  return {
    getStore,
    save,
    stored: (id: string) =>
      getStore()
        .getState()
        .document.graph.nodes.find((item) => item.id === id),
    parameters: (id: string) =>
      getStore()
        .getState()
        .document.graph.nodes.find((item) => item.id === id)?.parameters,
  };
}

const delayGraph = () =>
  doc(
    [
      node('trigger', 'manual-trigger'),
      { ...node('wait', 'delay'), parameters: { unit: 'seconds' } },
    ],
    [edge('trigger', 'wait')],
  );

const transformGraph = () =>
  doc(
    [
      node('trigger', 'manual-trigger'),
      { ...node('pick', 'transform'), parameters: { fields: {} } },
    ],
    [edge('trigger', 'pick')],
  );

const conditionGraph = () =>
  doc(
    [
      node('trigger', 'manual-trigger'),
      { ...node('check', 'condition'), parameters: { combinator: 'all', rules: [] } },
    ],
    [edge('trigger', 'check')],
  );

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

const applyButton = () => screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement;
const revertButton = () => screen.getByRole('button', { name: 'Revert' }) as HTMLButtonElement;

function apply() {
  fireEvent.click(applyButton());
}

describe('NodeDetailsPanel', () => {
  it('shows nothing without a selection', () => {
    render(
      <EditorStoreProvider initial={{ id: 'workflow-1', ...delayGraph() }} deps={{ save: vi.fn() }}>
        <NodeDetailsPanel />
      </EditorStoreProvider>,
    );
    expect(screen.queryByRole('complementary', { name: 'Node details' })).toBeNull();
  });

  it('renames the node on Apply and removes the name when it is cleared', () => {
    const { stored } = renderPanel(delayGraph(), 'wait');
    change('Name', '  Cool down ');
    expect(stored('wait')).not.toHaveProperty('name');
    expect(screen.queryByRole('heading', { name: 'Cool down' })).toBeNull();

    apply();
    expect(stored('wait')?.name).toBe('Cool down');
    expect(screen.getByRole('heading', { name: 'Cool down' })).toBeTruthy();
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Cool down');

    change('Name', '');
    apply();
    expect(stored('wait')).not.toHaveProperty('name');
  });

  it('shows only the name and the Apply row for a node without parameters', () => {
    renderPanel(
      doc([node('trigger', 'manual-trigger'), node('join', 'merge')], [edge('trigger', 'join')]),
      'join',
    );
    expect(screen.queryByText('No settings')).toBeNull();
    expect(screen.getByLabelText('Name')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeTruthy();
  });

  it('does not show the node type or id rows', () => {
    renderPanel(delayGraph(), 'wait');
    expect(screen.queryByText('ID')).toBeNull();
    expect(screen.queryByText('wait')).toBeNull();
    expect(screen.queryByText('Type')).toBeNull();
  });

  it('shows the node type under a custom name only', () => {
    const { stored } = renderPanel(delayGraph(), 'wait');
    const header = screen.getByRole('heading', { name: 'Delay' }).parentElement as HTMLElement;
    expect(within(header).queryByText('Delay', { selector: 'p' })).toBeNull();

    change('Name', 'Cool down');
    apply();
    expect(stored('wait')?.name).toBe('Cool down');
    const named = screen.getByRole('heading', { name: 'Cool down' }).parentElement as HTMLElement;
    expect(within(named).getByText('Delay', { selector: 'p' })).toBeTruthy();
  });

  it('puts the description before the name field', () => {
    renderPanel(delayGraph(), 'wait');
    const description = screen.getByText(getNodePresentation('delay').description);
    const name = screen.getByLabelText('Name');
    expect(
      description.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('shows the parameters of an unknown node type read-only, without Apply', () => {
    renderPanel(
      doc(
        [node('trigger', 'manual-trigger'), { ...node('odd', 'mystery'), parameters: { a: 1 } }],
        [],
      ),
      'odd',
    );
    expect(screen.getByText(/isn't available, so its parameters can't be edited/)).toBeTruthy();
    expect(screen.getByText(/"a": 1/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    expect(screen.queryByLabelText('Name')).toBeNull();
  });
});

describe('Apply and Revert', () => {
  it('changes nothing in the document until Apply, then writes once', () => {
    const { getStore, parameters, save } = renderPanel(delayGraph(), 'wait');
    const before = getStore().getState().document;
    expect(applyButton().disabled).toBe(true);
    expect(screen.queryByText('Unapplied changes')).toBeNull();

    change('Amount', '5');
    change('Unit', 'minutes');

    expect(getStore().getState().document).toBe(before);
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('Unapplied changes');
    expect(applyButton().disabled).toBe(false);

    apply();

    expect(parameters('wait')).toEqual({ unit: 'minutes', amount: 5 });
    expect(getStore().getState().past).toHaveLength(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Unapplied changes')).toBeNull();
    expect(applyButton().disabled).toBe(true);
  });

  it('reverts the whole Apply with one undo and shows the restored values', () => {
    const { getStore, parameters } = renderPanel(delayGraph(), 'wait');
    change('Amount', '5');
    change('Unit', 'minutes');
    apply();

    act(() => getStore().getState().undo());

    expect(parameters('wait')).toEqual({ unit: 'seconds' });
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Unit') as HTMLSelectElement).value).toBe('seconds');
  });

  it('applies a changed name and changed parameters as two history entries', () => {
    const { getStore, stored } = renderPanel(delayGraph(), 'wait');
    change('Name', 'Cool down');
    change('Amount', '5');
    apply();

    expect(stored('wait')).toMatchObject({ name: 'Cool down', parameters: { amount: 5 } });
    expect(getStore().getState().past).toHaveLength(2);
  });

  it('applies when Enter is pressed in a text input', () => {
    const { parameters } = renderPanel(delayGraph(), 'wait');
    change('Amount', '7');
    // happy-dom has no implicit submission: Enter in a text input submits through the form's
    // first submit button, which must be Apply.
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    const form = input.form;
    if (!form) throw new Error('the input is not in a form');
    expect(form.querySelector('[type="submit"]')).toBe(applyButton());
    fireEvent.submit(form);

    expect(parameters('wait')).toEqual({ unit: 'seconds', amount: 7 });
  });

  it('does nothing when the form is submitted without changes', () => {
    const { getStore } = renderPanel(delayGraph(), 'wait');
    const before = getStore().getState().document;
    const form = (screen.getByLabelText('Name') as HTMLInputElement).form;
    if (!form) throw new Error('the input is not in a form');

    fireEvent.submit(form);

    expect(getStore().getState().document).toBe(before);
    expect(getStore().getState().past).toHaveLength(0);
  });

  it('restores the applied values on Revert', () => {
    const { getStore, parameters } = renderPanel(delayGraph(), 'wait');
    const before = getStore().getState().document;
    change('Name', 'Cool down');
    change('Amount', '5');

    fireEvent.click(revertButton());

    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('Unapplied changes')).toBeNull();
    expect(applyButton().disabled).toBe(true);
    expect(revertButton().disabled).toBe(true);
    expect(getStore().getState().document).toBe(before);
    expect(parameters('wait')).toEqual({ unit: 'seconds' });
  });

  it('disables Apply while a field holds text it cannot write', () => {
    const { parameters } = renderPanel(delayGraph(), 'wait');
    change('Unit', 'minutes');
    change('Amount', '1.5');

    expect(screen.getByText('Enter a whole number')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Fix the marked fields to apply');
    expect(applyButton().disabled).toBe(true);
    fireEvent.submit(applyButton());
    expect(parameters('wait')).toEqual({ unit: 'seconds' });

    change('Amount', '3');
    expect(screen.getByRole('status').textContent).toBe('Unapplied changes');
    expect(applyButton().disabled).toBe(false);
    apply();
    expect(parameters('wait')).toEqual({ unit: 'minutes', amount: 3 });
  });

  it('clears a field that cannot be written on Revert', () => {
    renderPanel(delayGraph(), 'wait');
    change('Amount', '1.5');
    expect(revertButton().disabled).toBe(false);

    fireEvent.click(revertButton());

    expect(screen.queryByText('Enter a whole number')).toBeNull();
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('');
    change('Unit', 'minutes');
    expect(applyButton().disabled).toBe(false);
  });

  it('discards the draft when another node is selected', () => {
    const { getStore, parameters } = renderPanel(delayGraph(), 'wait');
    change('Amount', '5');

    act(() => getStore().getState().selectNode('trigger'));
    act(() => getStore().getState().selectNode('wait'));

    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('');
    expect(parameters('wait')).toEqual({ unit: 'seconds' });
    expect(applyButton().disabled).toBe(true);
  });
});

describe('Delay form', () => {
  it('warns about a missing amount, then stores what is typed', () => {
    const { parameters } = renderPanel(delayGraph(), 'wait');
    expect(screen.getByText('Required')).toBeTruthy();

    change('Amount', '12');
    // The form checks the draft, so the warning goes before Apply.
    expect(screen.queryByText('Required')).toBeNull();
    expect(parameters('wait')).toEqual({ unit: 'seconds' });

    apply();
    expect(parameters('wait')).toEqual({ unit: 'seconds', amount: 12 });
    expect(screen.queryByText('Required')).toBeNull();
  });

  it('keeps the old value and explains text that is not a whole number', () => {
    const { parameters } = renderPanel(delayGraph(), 'wait');
    change('Amount', '12');
    apply();
    change('Amount', '1.5');

    expect(screen.getByText('Enter a whole number')).toBeTruthy();
    expect(applyButton().disabled).toBe(true);
    expect(parameters('wait')).toEqual({ unit: 'seconds', amount: 12 });
  });

  it('unsets the amount when the field is cleared', () => {
    const { parameters } = renderPanel(delayGraph(), 'wait');
    change('Amount', '12');
    apply();
    change('Amount', '');
    expect(screen.getByText('Required')).toBeTruthy();

    apply();
    expect(parameters('wait')).toEqual({ unit: 'seconds' });
  });

  it('stores the unit and reports a delay that is too long on the form', () => {
    const { parameters } = renderPanel(delayGraph(), 'wait');
    change('Amount', '8');
    change('Unit', 'days');
    expect(screen.getByText('A delay can be at most 7 days')).toBeTruthy();

    apply();
    expect(parameters('wait')).toEqual({ unit: 'days', amount: 8 });
    expect(screen.getByText('A delay can be at most 7 days')).toBeTruthy();
  });

  it('puts the cursor in the field named by a focus request', async () => {
    const { getStore } = renderPanel(delayGraph(), 'wait');
    act(() =>
      getStore()
        .getState()
        .focusNode('wait', { select: true, field: ['amount'] }),
    );

    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Amount')));
    expect(getStore().getState().ui.focusField).toBeNull();
  });

  it('falls back to the nearest field that exists', async () => {
    const { getStore } = renderPanel(delayGraph(), 'wait');
    act(() =>
      getStore()
        .getState()
        .focusNode('wait', { select: true, field: ['amount', 'deeper', 'still'] }),
    );

    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Amount')));
  });
});

describe('Transform form', () => {
  it('adds a named field and picks its source from the upstream nodes', () => {
    const { parameters } = renderPanel(transformGraph(), 'pick');

    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');
    // Naming the row seeds its source with the default step, so there is something to apply.
    expect((screen.getByLabelText('email value') as HTMLSelectElement).value).toBe('trigger');
    expect(applyButton().disabled).toBe(false);

    apply();
    expect(parameters('pick')).toEqual({ fields: { email: '/trigger' } });

    change('email value path', 'body/email');
    apply();
    expect(parameters('pick')).toEqual({ fields: { email: '/trigger/body/email' } });
  });

  it('renames a field and keeps its value', () => {
    const { parameters } = renderPanel(transformGraph(), 'pick');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');
    change('email value', 'trigger');
    apply();

    change('Fields name 1', 'mail');
    apply();

    expect(parameters('pick')).toEqual({ fields: { mail: '/trigger' } });
  });

  it('does not write a name that another row uses, and blocks Apply until it is fixed', () => {
    const { parameters } = renderPanel(transformGraph(), 'pick');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');
    change('email value', 'trigger');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 2', 'email');

    expect(screen.getByText('Name already used')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Fix the marked fields to apply');
    expect(applyButton().disabled).toBe(true);

    change('Fields name 2', 'phone');
    expect(applyButton().disabled).toBe(false);
    apply();
    expect(parameters('pick')).toEqual({ fields: { email: '/trigger', phone: '/trigger' } });
  });

  it('keeps the first row when a row with the same name is removed', () => {
    const { parameters } = renderPanel(transformGraph(), 'pick');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');
    change('email value', 'trigger');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 2', 'email');

    const [, duplicate] = screen.getAllByRole('button', { name: 'Remove email' });
    if (!duplicate) throw new Error('expected two rows named email');
    fireEvent.click(duplicate);
    apply();

    expect(parameters('pick')).toEqual({ fields: { email: '/trigger' } });
  });

  it('drops the stored key when its name is cleared, and restores the value when named again', () => {
    const { parameters } = renderPanel(transformGraph(), 'pick');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');
    change('email value', 'trigger');
    apply();
    expect(applyButton().disabled).toBe(true);

    change('Fields name 1', '');
    // What is on screen (an unnamed row without a value) is what Apply writes.
    expect(screen.getByText('Name this field first')).toBeTruthy();
    expect(screen.getByText('Unapplied changes')).toBeTruthy();
    expect(applyButton().disabled).toBe(false);

    change('Fields name 1', 'email');
    expect(screen.queryByText('Unapplied changes')).toBeNull();
    expect((screen.getByLabelText('email value') as HTMLSelectElement).value).toBe('trigger');
    change('Fields name 1', '');
    apply();

    expect(parameters('pick')).toEqual({ fields: {} });
    expect((screen.getByLabelText('Fields name 1') as HTMLInputElement).value).toBe('');
    expect(applyButton().disabled).toBe(true);
  });

  it('removes a field', () => {
    const { parameters } = renderPanel(transformGraph(), 'pick');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');
    change('email value', 'trigger');
    apply();

    fireEvent.click(screen.getByRole('button', { name: 'Remove email' }));
    expect(screen.queryByLabelText('Fields name 1')).toBeNull();
    apply();

    expect(parameters('pick')).toEqual({ fields: {} });
  });

  it('asks to connect the node when nothing is upstream', () => {
    renderPanel(
      doc(
        [
          node('trigger', 'manual-trigger'),
          { ...node('pick', 'transform'), parameters: { fields: {} } },
        ],
        [],
      ),
      'pick',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');

    const select = screen.getByLabelText('email value') as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(screen.getByRole('option', { name: 'Connect this node first' })).toBeTruthy();
  });

  it('shows a pointer to a node that no longer exists as a missing node', () => {
    renderPanel(
      doc(
        [
          node('trigger', 'manual-trigger'),
          { ...node('pick', 'transform'), parameters: { fields: { email: '/ghost/x' } } },
        ],
        [edge('trigger', 'pick')],
      ),
      'pick',
    );

    expect(screen.getByRole('option', { name: 'Missing node' })).toBeTruthy();
    expect((screen.getByLabelText('email value') as HTMLSelectElement).value).toBe('ghost');
    expect(screen.getByText('Points at a node that is not upstream')).toBeTruthy();
  });

  it('leaves a pointer the user did not touch exactly as stored', () => {
    const { parameters } = renderPanel(
      doc(
        [
          node('trigger', 'manual-trigger'),
          { ...node('pick', 'transform'), parameters: { fields: { email: '/trigger/a~1b//c' } } },
        ],
        [edge('trigger', 'pick')],
      ),
      'pick',
    );
    expect(applyButton().disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 2', 'phone');
    change('phone value', 'trigger');
    apply();

    expect(parameters('pick')).toEqual({
      fields: { email: '/trigger/a~1b//c', phone: '/trigger' },
    });
  });
});

describe('Step picker and default step', () => {
  it('offers only steps that always run before the node', () => {
    renderPanel(
      doc(
        [
          node('trigger', 'manual-trigger'),
          node('check', 'condition'),
          { ...node('a', 'transform'), name: 'Transform A' },
          node('wait', 'delay'),
          node('merge', 'merge'),
          { ...node('pick', 'transform'), parameters: { fields: { email: '/trigger/email' } } },
        ],
        [
          edge('trigger', 'check'),
          edge('check', 'a', 'true'),
          edge('check', 'wait', 'false'),
          edge('a', 'merge'),
          edge('wait', 'merge'),
          edge('merge', 'pick'),
        ],
      ),
      'pick',
    );
    const options = within(screen.getByLabelText('email value')).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'Manual trigger',
      'Condition',
      'Merge',
    ]);
  });

  it('starts a new Transform entry at the default step once it is named', () => {
    const { getStore } = renderPanel(
      doc(
        [
          node('trigger', 'manual-trigger'),
          { ...node('pick', 'transform'), parameters: { fields: {} } },
        ],
        [edge('trigger', 'pick')],
      ),
      'pick',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');
    expect((screen.getByLabelText('email value') as HTMLSelectElement).value).toBe('trigger');
    apply();
    expect(
      getStore()
        .getState()
        .document.graph.nodes.find((item) => item.id === 'pick')?.parameters,
    ).toEqual({ fields: { email: '/trigger' } });
  });

  it('starts a new Condition rule at the default step once it has an operator', () => {
    renderPanel(
      doc(
        [node('trigger', 'manual-trigger'), node('check', 'condition')],
        [edge('trigger', 'check')],
      ),
      'check',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add Rule' }));
    change('Operator', 'exists');
    expect((screen.getByLabelText('Field') as HTMLSelectElement).value).toBe('trigger');
  });
});

describe('Condition form', () => {
  it('builds a rule step by step and keeps the pointer when the operator changes', () => {
    const { parameters } = renderPanel(conditionGraph(), 'check');
    expect(screen.getByText('Add at least one')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add Rule' }));
    expect(screen.getByText('Rule 1')).toBeTruthy();
    expect(screen.getByText('Required')).toBeTruthy();

    change('Operator', 'equals');
    apply();
    expect(parameters('check')).toEqual({
      combinator: 'all',
      rules: [{ operator: 'equals', pointer: '/trigger' }],
    });

    change('Field', 'trigger');
    change('Value', '18');
    expect(screen.getByText('Read as number')).toBeTruthy();
    apply();
    expect(parameters('check')).toEqual({
      combinator: 'all',
      rules: [{ operator: 'equals', pointer: '/trigger', value: 18 }],
    });

    change('Operator', 'exists');
    expect(screen.queryByLabelText('Value')).toBeNull();
    apply();
    expect(parameters('check')).toEqual({
      combinator: 'all',
      rules: [{ operator: 'exists', pointer: '/trigger' }],
    });
  });

  it('removes a rule', () => {
    const { parameters } = renderPanel(conditionGraph(), 'check');
    fireEvent.click(screen.getByRole('button', { name: 'Add Rule' }));
    apply();
    expect(parameters('check')).toEqual({ combinator: 'all', rules: [{}] });

    fireEvent.click(screen.getByRole('button', { name: 'Remove Rule 1' }));
    apply();

    expect(parameters('check')).toEqual({ combinator: 'all', rules: [] });
  });

  it('stores the match mode with its readable label', () => {
    const { parameters } = renderPanel(conditionGraph(), 'check');
    expect(screen.getByRole('option', { name: 'Any rule' })).toBeTruthy();

    change('Match', 'any');
    apply();

    expect(parameters('check')).toEqual({ combinator: 'any', rules: [] });
  });
});

const valueBoxes = () => screen.getAllByLabelText('Value') as HTMLTextAreaElement[];

function changeAt(label: string, index: number, value: string) {
  const element = screen.getAllByLabelText(label)[index];
  if (!element) throw new Error(`no ${label} at ${index}`);
  fireEvent.change(element, { target: { value } });
}

describe('Condition rules as a union and an array', () => {
  it('keeps the shared properties when the operator switches variant and drops the rest', () => {
    const { parameters } = renderPanel(
      doc(
        [
          node('trigger', 'manual-trigger'),
          {
            ...node('check', 'condition'),
            parameters: {
              combinator: 'all',
              rules: [{ operator: 'equals', pointer: '/trigger/a~1b', value: 18 }],
            },
          },
        ],
        [edge('trigger', 'check')],
      ),
      'check',
    );

    change('Operator', 'exists');
    expect(screen.queryByLabelText('Value')).toBeNull();
    apply();
    expect(parameters('check')).toEqual({
      combinator: 'all',
      rules: [{ operator: 'exists', pointer: '/trigger/a~1b' }],
    });

    // Back to a variant with a value: the value was dropped, so the field is empty and required.
    change('Operator', 'greaterThan');
    expect((screen.getByLabelText('Value') as HTMLTextAreaElement).value).toBe('');
    expect(screen.getByText('Required')).toBeTruthy();
    apply();
    expect(parameters('check')).toEqual({
      combinator: 'all',
      rules: [{ operator: 'greaterThan', pointer: '/trigger/a~1b' }],
    });
  });

  it('starts an item added with Add as an empty object, with the choice first', () => {
    const { parameters } = renderPanel(conditionGraph(), 'check');
    fireEvent.click(screen.getByRole('button', { name: 'Add Rule' }));
    apply();

    expect(parameters('check')).toEqual({ combinator: 'all', rules: [{}] });
    expect((screen.getByLabelText('Operator') as HTMLSelectElement).value).toBe('');
    expect(screen.getByRole('option', { name: 'Select…' })).toBeTruthy();
    expect(screen.queryByLabelText('Value')).toBeNull();
  });

  it('keeps each remaining item its own values when a middle item is removed', () => {
    const { parameters } = renderPanel(conditionGraph(), 'check');
    for (let index = 0; index < 3; index += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Add Rule' }));
      changeAt('Operator', index, 'equals');
      changeAt('Value', index, String(index + 1));
    }
    expect(valueBoxes().map((box) => box.value)).toEqual(['1', '2', '3']);

    fireEvent.click(screen.getByRole('button', { name: 'Remove Rule 2' }));

    // The removed item's local text must not move to the item after it.
    expect(valueBoxes().map((box) => box.value)).toEqual(['1', '3']);
    apply();
    expect(parameters('check')).toEqual({
      combinator: 'all',
      rules: [
        { operator: 'equals', pointer: '/trigger', value: 1 },
        { operator: 'equals', pointer: '/trigger', value: 3 },
      ],
    });
  });
});

describe('JSON values', () => {
  it.each([
    ['18', 18, 'number'],
    ['true', true, 'true/false'],
    ['null', null, 'empty'],
    ['"hello"', 'hello', 'text'],
    ['[1, 2]', [1, 2], 'list'],
    ['{"a": 1}', { a: 1 }, 'object'],
  ])('writes %s as the parsed value with its Read as tag', (text, expected, tag) => {
    const { parameters } = renderPanel(
      doc(
        [
          node('trigger', 'manual-trigger'),
          {
            ...node('check', 'condition'),
            parameters: { combinator: 'all', rules: [{ operator: 'equals' }] },
          },
        ],
        [edge('trigger', 'check')],
      ),
      'check',
    );

    change('Value', text);
    expect(screen.getByText(`Read as ${tag}`)).toBeTruthy();
    apply();

    expect(parameters('check')).toEqual({
      combinator: 'all',
      rules: [{ operator: 'equals', value: expected }],
    });
  });
});

describe('Draft lifetime', () => {
  it('discards an unapplied draft on undo and on redo', () => {
    const { getStore, parameters } = renderPanel(delayGraph(), 'wait');
    change('Amount', '5');
    apply();
    change('Amount', '9');
    expect(screen.getByText('Unapplied changes')).toBeTruthy();

    act(() => getStore().getState().undo());
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('Unapplied changes')).toBeNull();
    expect(applyButton().disabled).toBe(true);

    change('Amount', '9');
    act(() => getStore().getState().redo());
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('5');
    expect(screen.queryByText('Unapplied changes')).toBeNull();
    expect(parameters('wait')).toEqual({ unit: 'seconds', amount: 5 });
  });

  it('shows the applied values, not the draft, after the panel is closed and reopened', () => {
    const { getStore, parameters } = renderPanel(delayGraph(), 'wait');
    change('Amount', '5');
    apply();
    change('Amount', '9');
    change('Name', 'Cool down');

    act(() => getStore().getState().selectNode(null));
    expect(screen.queryByRole('complementary', { name: 'Node details' })).toBeNull();
    act(() => getStore().getState().selectNode('wait'));

    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('5');
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('');
    expect(parameters('wait')).toEqual({ unit: 'seconds', amount: 5 });
    expect(applyButton().disabled).toBe(true);
  });

  it('stops blocking when the map row holding a duplicate name is removed', () => {
    renderPanel(transformGraph(), 'pick');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 1', 'email');
    change('email value', 'trigger');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 2', 'email');
    fireEvent.click(screen.getByRole('button', { name: 'Add field' }));
    change('Fields name 3', 'phone');
    change('phone value', 'trigger');
    expect(applyButton().disabled).toBe(true);

    const [, duplicate] = screen.getAllByRole('button', { name: 'Remove email' });
    if (!duplicate) throw new Error('expected two rows named email');
    fireEvent.click(duplicate);

    expect(applyButton().disabled).toBe(false);
  });
});

describe('Focus requests for another node', () => {
  it('are ignored and left in place', async () => {
    const { getStore } = renderPanel(delayGraph(), 'wait');
    act(() =>
      getStore().setState((state) => ({
        ui: { ...state.ui, focusField: { nodeId: 'trigger', path: ['amount'] } },
      })),
    );
    // Let any effect run.
    await act(async () => {});

    expect(document.activeElement).not.toBe(screen.getByLabelText('Amount'));
    expect(getStore().getState().ui.focusField).toEqual({ nodeId: 'trigger', path: ['amount'] });
  });
});

/** Renders one field outside the panel, with a draft and the set of blocking widgets on screen. */
function FieldHarness({
  field,
  initial,
  onDraft,
}: {
  field: ParameterField;
  initial: unknown;
  onDraft: (draft: unknown) => void;
}) {
  const [draft, setDraft] = useState<unknown>(initial);
  const [blocking, setBlockingKeys] = useState<string[]>([]);
  // Stable, like the panel's: a widget re-registers whenever this function changes.
  const setBlocking = useCallback(
    (key: string, on: boolean) =>
      setBlockingKeys((keys) => (on ? [...keys, key] : keys.filter((item) => item !== key))),
    [],
  );
  return (
    <ParameterContext.Provider
      value={{
        nodeId: 'n',
        steps: [],
        defaultPointer: undefined,
        issues: [],
        change: (path: FieldPath, value: unknown) => {
          const next = setAtPath(draft, path, value);
          setDraft(next);
          onDraft(next);
        },
        setBlocking,
      }}
    >
      <FieldView field={field} path={['f']} value={(draft as JsonObject)['f']} label="F" />
      <output aria-label="blocking">{blocking.length > 0 ? 'blocked' : 'clear'}</output>
    </ParameterContext.Provider>
  );
}

function renderField(field: ParameterField, initial: JsonObject) {
  const drafts: unknown[] = [];
  render(<FieldHarness field={field} initial={initial} onDraft={(draft) => drafts.push(draft)} />);
  return drafts;
}

describe('Fields without a real definition', () => {
  // No node definition produces an `unsupported` field, so this is checked on a hand-built one.
  const unsupported: ParameterField = { kind: 'unsupported', schema: {} };

  it('writes an unsupported field only when its JSON parses, and blocks while it does not', () => {
    const drafts = renderField(unsupported, { f: { a: 1 } });
    const box = screen.getByLabelText('F');

    fireEvent.change(box, { target: { value: '{"a": ' } });
    expect(screen.getByText('This is not valid JSON')).toBeTruthy();
    expect(screen.getByLabelText('blocking').textContent).toBe('blocked');
    expect(drafts).toEqual([]);

    fireEvent.change(box, { target: { value: '[1, 2]' } });
    expect(screen.queryByText('This is not valid JSON')).toBeNull();
    expect(screen.getByLabelText('blocking').textContent).toBe('clear');
    expect(drafts).toEqual([{ f: [1, 2] }]);
  });

  it('stops blocking when the array item holding an unparseable number is removed', () => {
    const item: ParameterField = {
      kind: 'object',
      properties: [{ key: 'n', required: false, field: { kind: 'integer' } }],
    };
    renderField({ kind: 'array', title: 'Things', item }, { f: [{}, {}] });

    fireEvent.change(screen.getAllByLabelText('N')[1] as HTMLElement, { target: { value: 'x' } });
    expect(screen.getByLabelText('blocking').textContent).toBe('blocked');

    fireEvent.click(screen.getByRole('button', { name: 'Remove Thing 2' }));
    expect(screen.getByLabelText('blocking').textContent).toBe('clear');
  });

  it('stops blocking when a union variant switch unmounts the blocking number', () => {
    const union: ParameterField = {
      kind: 'union',
      discriminator: 'mode',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
      variants: [
        { values: ['a'], properties: [{ key: 'n', required: false, field: { kind: 'integer' } }] },
        {
          values: ['b'],
          properties: [{ key: 'level', required: false, field: { kind: 'string', default: 'x' } }],
        },
      ],
    };
    const drafts = renderField(union, { f: { mode: 'a' } });

    fireEvent.change(screen.getByLabelText('N'), { target: { value: 'x' } });
    expect(screen.getByLabelText('blocking').textContent).toBe('blocked');

    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'b' } });
    expect(screen.getByLabelText('blocking').textContent).toBe('clear');
    // The new variant is seeded with its defaults.
    expect(drafts.at(-1)).toEqual({ f: { mode: 'b', level: 'x' } });
  });
});
