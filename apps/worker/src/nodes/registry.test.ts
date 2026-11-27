import { nodeDefinitions } from '@wira/contracts';
import { describe, expect, it } from 'vitest';
import { workerNodeRegistry } from './registry';

describe('workerNodeRegistry', () => {
  it('registers every node definition', () => {
    for (const definition of nodeDefinitions) {
      expect(
        workerNodeRegistry.get(definition.type, definition.version),
        definition.type,
      ).toBeDefined();
    }
  });

  it('runs Delay in the interpreter and everything else as a task', () => {
    const executions = Object.fromEntries(
      nodeDefinitions.map((definition) => [
        definition.type,
        workerNodeRegistry.get(definition.type, definition.version)?.execution,
      ]),
    );
    expect(executions).toEqual({
      'manual-trigger': 'task',
      transform: 'task',
      condition: 'task',
      merge: 'task',
      delay: 'sleep',
    });
  });
});
