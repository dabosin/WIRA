import { INTERPRETER_TASK, type InterpreterInput } from '@wira/contracts';
import type { HatchetClient } from '@hatchet-dev/typescript-sdk/v1';

export interface RunLauncher {
  launch(input: InterpreterInput): Promise<{ hatchetRunId: string }>;
}

export function createHatchetRunLauncher(hatchet: HatchetClient): RunLauncher {
  return {
    async launch(input) {
      const ref = await hatchet.runNoWait(INTERPRETER_TASK, input);
      return { hatchetRunId: await ref.runId };
    },
  };
}
