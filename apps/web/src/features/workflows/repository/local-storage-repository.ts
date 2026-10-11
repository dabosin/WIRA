import { manualTriggerDefinition } from '@wira/contracts';
import { StoredWorkflow, type WorkflowRepository } from './stored-workflow';

export const WORKFLOWS_STORAGE_KEY = 'wira.workflows.v1';

export function createLocalStorageWorkflowRepository(
  storage: Storage,
  now: () => Date = () => new Date(),
): WorkflowRepository {
  function readEntries(): unknown[] {
    const raw = storage.getItem(WORKFLOWS_STORAGE_KEY);
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // falls through to the warning below
    }
    console.warn(`Ignoring unreadable ${WORKFLOWS_STORAGE_KEY} in localStorage`);
    return [];
  }

  function parseEntry(entry: unknown): StoredWorkflow | null {
    const result = StoredWorkflow.safeParse(entry);
    if (result.success) return result.data;
    console.warn('Skipping a stored workflow that failed validation', result.error.issues);
    return null;
  }

  function writeEntries(entries: unknown[]): void {
    storage.setItem(WORKFLOWS_STORAGE_KEY, JSON.stringify(entries));
  }

  function readWorkflows(): StoredWorkflow[] {
    return readEntries()
      .map(parseEntry)
      .filter((workflow) => workflow !== null);
  }

  return {
    async list() {
      return readWorkflows().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    async get(id) {
      return readWorkflows().find((workflow) => workflow.id === id) ?? null;
    },

    async create(name) {
      const timestamp = now().toISOString();
      const triggerId = `${manualTriggerDefinition.type}-${crypto.randomUUID()}`;
      const workflow: StoredWorkflow = {
        id: crypto.randomUUID(),
        name: name.trim(),
        graph: {
          formatVersion: 1,
          nodes: [
            { id: triggerId, type: manualTriggerDefinition.type, typeVersion: 1, parameters: {} },
          ],
          edges: [],
        },
        positions: { [triggerId]: { x: 0, y: 0 } },
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      writeEntries([...readEntries(), workflow]);
      return workflow;
    },

    async save(input) {
      const entries = readEntries();
      const index = entries.findIndex((entry) => parseEntry(entry)?.id === input.id);
      const existing = index === -1 ? null : parseEntry(entries[index]);
      if (!existing) throw new Error(`Workflow ${input.id} not found`);
      const updated: StoredWorkflow = {
        ...existing,
        graph: input.graph,
        positions: input.positions,
        updatedAt: now().toISOString(),
      };
      entries[index] = updated;
      writeEntries(entries);
      return updated;
    },
  };
}
