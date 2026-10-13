import { DelayParameters, delaySeconds, type JsonObject } from '@wira/contracts';

export function delaySecondsFor(parameters: JsonObject): number {
  return delaySeconds(DelayParameters.parse(parameters));
}
