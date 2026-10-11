// @vitest-environment happy-dom

import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from '../../../test/memory-storage';
import { renderApp } from '../../../test/render-app';
import { createLocalStorageWorkflowRepository } from '../repository/local-storage-repository';
import type { StoredWorkflow, WorkflowRepository } from '../repository/stored-workflow';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WorkflowsPage', () => {
  it('shows an empty state', async () => {
    renderApp('/workflows', createLocalStorageWorkflowRepository(memoryStorage()));
    expect(await screen.findByText('No workflows yet.')).toBeTruthy();
  });

  it('lists workflows with their node count', async () => {
    const repository = createLocalStorageWorkflowRepository(memoryStorage());
    await repository.create('Lead pipeline');

    renderApp('/workflows', repository);

    expect(await screen.findByRole('link', { name: 'Lead pipeline' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '1' })).toBeTruthy();
  });

  it('keeps Create disabled until a name is entered', async () => {
    renderApp('/workflows', createLocalStorageWorkflowRepository(memoryStorage()));

    fireEvent.click(await screen.findByRole('button', { name: 'Create workflow' }));

    const create = await screen.findByRole('button', { name: 'Create' });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '   ' } });
    expect((create as HTMLButtonElement).disabled).toBe(true);
  });

  it('creates a workflow and opens it', async () => {
    const repository = createLocalStorageWorkflowRepository(memoryStorage());
    const { router } = renderApp('/workflows', repository);

    fireEvent.click(await screen.findByRole('button', { name: 'Create workflow' }));
    fireEvent.change(await screen.findByLabelText('Name'), {
      target: { value: 'Lead pipeline' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(router.state.location.pathname).not.toBe('/workflows'));
    const [created] = await repository.list();
    expect(created?.name).toBe('Lead pipeline');
    expect(router.state.location.pathname).toBe(`/workflows/${created?.id}`);
  });

  it('stores a padded name trimmed', async () => {
    const repository = createLocalStorageWorkflowRepository(memoryStorage());
    const { router } = renderApp('/workflows', repository);

    fireEvent.click(await screen.findByRole('button', { name: 'Create workflow' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: '  Lead  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(router.state.location.pathname).not.toBe('/workflows'));
    const [created] = await repository.list();
    expect(created?.name).toBe('Lead');
  });

  it('creates a workflow when the form is submitted from the Name field', async () => {
    const repository = createLocalStorageWorkflowRepository(memoryStorage());
    const { router } = renderApp('/workflows', repository);

    fireEvent.click(await screen.findByRole('button', { name: 'Create workflow' }));
    const name = await screen.findByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Lead pipeline' } });
    // happy-dom does not run implicit form submission on Enter, so submit the form directly.
    const form = name.closest('form');
    if (!form) throw new Error('Name field is not inside a form');
    fireEvent.submit(form);

    await waitFor(() => expect(router.state.location.pathname).not.toBe('/workflows'));
    expect((await repository.list())[0]?.name).toBe('Lead pipeline');
  });

  it('clears the typed name when the dialog is cancelled and reopened', async () => {
    renderApp('/workflows', createLocalStorageWorkflowRepository(memoryStorage()));

    fireEvent.click(await screen.findByRole('button', { name: 'Create workflow' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByLabelText('Name')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Create workflow' }));
    expect(((await screen.findByLabelText('Name')) as HTMLInputElement).value).toBe('');
  });

  it('clears the typed name when the dialog is closed with Escape', async () => {
    renderApp('/workflows', createLocalStorageWorkflowRepository(memoryStorage()));

    fireEvent.click(await screen.findByRole('button', { name: 'Create workflow' }));
    const name = await screen.findByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Draft' } });
    fireEvent.keyDown(name, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByLabelText('Name')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Create workflow' }));
    expect(((await screen.findByLabelText('Name')) as HTMLInputElement).value).toBe('');
  });

  it('clears a previous error when the dialog is closed and reopened', async () => {
    const failing: WorkflowRepository = {
      ...createLocalStorageWorkflowRepository(memoryStorage()),
      create: () => Promise.reject(new Error('storage is full')),
    };
    renderApp('/workflows', failing);

    fireEvent.click(await screen.findByRole('button', { name: 'Create workflow' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Lead' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect((await screen.findByRole('alert')).textContent).toContain('storage is full');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByLabelText('Name')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Create workflow' }));
    await screen.findByLabelText('Name');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  describe('while a create is pending', () => {
    function pendingRepository() {
      const inner = createLocalStorageWorkflowRepository(memoryStorage());
      let resolveCreate: () => void = () => {};
      const repository: WorkflowRepository = {
        ...inner,
        create: (name) =>
          new Promise<StoredWorkflow>((resolve) => {
            resolveCreate = () => resolve(inner.create(name));
          }),
      };
      return { repository, finish: () => resolveCreate() };
    }

    async function startCreate() {
      const { repository, finish } = pendingRepository();
      const view = renderApp('/workflows', repository);
      fireEvent.click(await screen.findByRole('button', { name: 'Create workflow' }));
      fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Lead' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create' }));
      await waitFor(() =>
        expect((screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(
          true,
        ),
      );
      return { ...view, finish };
    }

    it('disables Cancel and keeps the dialog open on Escape, then navigates once settled', async () => {
      const { router, finish } = await startCreate();

      expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(
        true,
      );
      fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' });
      expect(screen.getByLabelText('Name')).toBeTruthy();

      finish();
      await waitFor(() => expect(router.state.location.pathname).not.toBe('/workflows'));
    });
  });
});
