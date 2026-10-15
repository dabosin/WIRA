import type { JsonValue } from '@wira/contracts';

const escapeSegment = (segment: string) => segment.replace(/~/g, '~0').replace(/\//g, '~1');
const unescapeSegment = (segment: string) => segment.replace(/~1/g, '/').replace(/~0/g, '~');

/** `/<nodeId>/<segments...>`; the path is what the user types, separated by `/`. */
export function encodePointer(nodeId: string, path: string): string {
  const segments = path.split('/').filter((segment) => segment !== '');
  return ['', nodeId, ...segments].map(escapeSegment).join('/');
}

export function decodePointer(pointer: unknown): { nodeId: string; path: string } {
  if (typeof pointer !== 'string' || !pointer.startsWith('/')) return { nodeId: '', path: '' };
  const [nodeId = '', ...rest] = pointer.slice(1).split('/').map(unescapeSegment);
  return { nodeId, path: rest.join('/') };
}

export type NumberText =
  { kind: 'empty' } | { kind: 'invalid'; message: string } | { kind: 'ok'; value: number };

export function parseNumberText(text: string, integer: boolean): NumberText {
  const trimmed = text.trim();
  if (trimmed === '') return { kind: 'empty' };
  const value = Number(trimmed);
  if (!Number.isFinite(value) || (integer && !Number.isInteger(value))) {
    return { kind: 'invalid', message: integer ? 'Enter a whole number' : 'Enter a number' };
  }
  return { kind: 'ok', value };
}

/** Valid JSON is stored parsed; anything else is stored as the text typed. Empty means unset. */
export function parseJsonText(text: string): JsonValue | undefined {
  if (text.trim() === '') return undefined;
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

/** The text that `parseJsonText` turns back into `value`. */
export function formatJsonValue(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') {
    return parseJsonText(value) === value ? value : JSON.stringify(value);
  }
  return JSON.stringify(value);
}

export function jsonTag(value: JsonValue | undefined): string | null {
  if (value === undefined) return null;
  if (value === null) return 'empty';
  if (Array.isArray(value)) return 'list';
  switch (typeof value) {
    case 'string':
      return 'text';
    case 'number':
      return 'number';
    case 'boolean':
      return 'true/false';
    case 'object':
      return 'object';
    default:
      return null;
  }
}
