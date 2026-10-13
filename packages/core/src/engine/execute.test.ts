import type { JsonObject, WorkflowNode } from '@wira/contracts';
import { describe, expect, it, vi } from 'vitest';
import { executeGraph } from './execute';
import { failingBranch, fanOutJoin, fanOutJoinPayload } from './fixtures';

function hold() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release };
}

describe('executeGraph', () => {
  it('starts both branches before either finishes and joins their outputs', async () => {
    const name = hold();
    const contact = hold();
    const seen: Record<string, JsonObject> = {};
    const started: string[] = [];

    const spawn = (node: WorkflowNode, inputs: JsonObject) => {
      started.push(node.id);
      seen[node.id] = inputs;
      const gate =
        node.id === 'name' ? name.gate : node.id === 'contact' ? contact.gate : undefined;
      return Promise.resolve(gate).then(() => ({ from: node.id }));
    };

    const pending = executeGraph(fanOutJoin, spawn);
    await vi.waitFor(() => {
      expect(started).toContain('name');
      expect(started).toContain('contact');
    });
    expect(started).not.toContain('merge');
    expect(started).not.toContain('join');

    name.release();
    contact.release();
    const result = await pending;

    expect(result.status).toBe('succeeded');
    expect(seen.trigger).toEqual({});
    expect(seen.name).toEqual({ trigger: { from: 'trigger' } });
    expect(seen.merge).toEqual({ name: { from: 'name' }, contact: { from: 'contact' } });
    expect(seen.join).toEqual({ merge: { from: 'merge' } });
  });

  it('skips the descendants of a failed node and still runs the other branch', async () => {
    const started: string[] = [];
    const result = await executeGraph(failingBranch, async (node) => {
      started.push(node.id);
      if (node.id === 'contact') throw new Error('missing pointer');
      return { from: node.id };
    });

    expect(result.status).toBe('failed');
    if (result.status === 'failed') expect(result.failedNodes).toEqual(['contact']);
    expect(started).toContain('name');
    expect(started).not.toContain('merge');
    expect(started).not.toContain('join');
  });

  it('builds the fan-out fixture around the sample payload', () => {
    expect(fanOutJoinPayload).toEqual({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
    });
    expect(fanOutJoin.nodes.map((node) => node.id)).toEqual([
      'trigger',
      'name',
      'contact',
      'merge',
      'join',
    ]);
    expect(failingBranch.nodes.find((node) => node.id === 'contact')?.parameters).toEqual({
      fields: { email: '/trigger/phone' },
    });
  });
});
