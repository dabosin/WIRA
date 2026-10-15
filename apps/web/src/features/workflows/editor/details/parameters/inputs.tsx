import type { JsonValue } from '@wira/contracts';
import { pathKey, type FieldPath, type Option } from '@wira/core';
import { useState } from 'react';
import { Input } from '../../../../../components/ui/input';
import { Select } from '../../../../../components/ui/select';
import { Textarea } from '../../../../../components/ui/textarea';
import {
  decodePointer,
  encodePointer,
  formatJsonValue,
  jsonTag,
  parseJsonText,
  parseNumberText,
} from './codecs';
import { useBlocking, useParameterContext } from './parameter-context';

interface InputProps {
  id: string;
  path: FieldPath;
  value: unknown;
}

export function StringInput({ id, path, value }: InputProps) {
  const { change } = useParameterContext();
  return (
    <Input
      id={id}
      data-field-path={pathKey(path)}
      value={typeof value === 'string' ? value : ''}
      onChange={(event) => change(path, event.target.value === '' ? undefined : event.target.value)}
    />
  );
}

export function NumberInput({ id, path, value, integer }: InputProps & { integer: boolean }) {
  const { change } = useParameterContext();
  // The text is local so that "1." or "-" can be typed; only a valid number reaches the draft.
  const [text, setText] = useState(typeof value === 'number' ? String(value) : '');
  const [error, setError] = useState<string | undefined>();
  useBlocking(path, error !== undefined);

  function onChange(next: string) {
    setText(next);
    const parsed = parseNumberText(next, integer);
    if (parsed.kind === 'invalid') {
      setError(parsed.message);
      return;
    }
    setError(undefined);
    change(path, parsed.kind === 'empty' ? undefined : parsed.value);
  }

  return (
    <>
      <Input
        id={id}
        data-field-path={pathKey(path)}
        inputMode={integer ? 'numeric' : 'decimal'}
        value={text}
        aria-invalid={error ? true : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </>
  );
}

export function BooleanInput({ id, path, value }: InputProps) {
  const { change } = useParameterContext();
  return (
    <input
      id={id}
      type="checkbox"
      data-field-path={pathKey(path)}
      className="size-4 self-start accent-accent"
      checked={value === true}
      onChange={(event) => change(path, event.target.checked)}
    />
  );
}

export function EnumInput({ id, path, value, options }: InputProps & { options: Option[] }) {
  const { change } = useParameterContext();
  const known = options.some((option) => option.value === value);
  return (
    <Select
      id={id}
      data-field-path={pathKey(path)}
      value={known ? String(value) : ''}
      onChange={(event) => change(path, event.target.value === '' ? undefined : event.target.value)}
    >
      {known ? null : <option value="">Select…</option>}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}

/**
 * A step picker plus a path typed after it: `/<nodeId>/<path>` in the draft. Decoding and encoding
 * is lossy (escaped slashes, empty segments), so the value is only rewritten after the user edits it.
 */
export function PointerInput({ id, path, value, label }: InputProps & { label: string }) {
  const { ancestors, change } = useParameterContext();
  const decoded = decodePointer(value);
  const [pathText, setPathText] = useState(decoded.path);
  const known = ancestors.some((ancestor) => ancestor.id === decoded.nodeId);

  function write(nodeId: string, text: string) {
    change(path, nodeId === '' ? undefined : encodePointer(nodeId, text));
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Select
        id={id}
        data-field-path={pathKey(path)}
        disabled={ancestors.length === 0 && decoded.nodeId === ''}
        value={decoded.nodeId}
        onChange={(event) => write(event.target.value, pathText)}
      >
        {decoded.nodeId === '' ? (
          <option value="">
            {ancestors.length === 0 ? 'Connect this node first' : 'Select a step…'}
          </option>
        ) : null}
        {decoded.nodeId !== '' && !known ? (
          <option value={decoded.nodeId}>Missing node</option>
        ) : null}
        {ancestors.map((ancestor) => (
          <option key={ancestor.id} value={ancestor.id}>
            {ancestor.label}
          </option>
        ))}
      </Select>
      <Input
        aria-label={`${label} path`}
        placeholder="Path, e.g. body/email"
        disabled={decoded.nodeId === ''}
        value={pathText}
        onChange={(event) => {
          setPathText(event.target.value);
          write(decoded.nodeId, event.target.value);
        }}
      />
    </div>
  );
}

export function JsonInput({ id, path, value }: InputProps) {
  const { change } = useParameterContext();
  const [text, setText] = useState(() => formatJsonValue(value));
  const tag = jsonTag(parseJsonText(text));
  return (
    <>
      <Textarea
        id={id}
        data-field-path={pathKey(path)}
        rows={2}
        className="font-mono"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          change(path, parseJsonText(event.target.value));
        }}
      />
      {tag ? <p className="text-xs text-label-tertiary">Read as {tag}</p> : null}
    </>
  );
}

/** A field the renderer does not know: edit the raw JSON. */
export function UnsupportedInput({ id, path, value }: InputProps) {
  const { change } = useParameterContext();
  const [text, setText] = useState(() => JSON.stringify((value ?? null) as JsonValue, null, 2));
  const [invalid, setInvalid] = useState(false);
  useBlocking(path, invalid);
  return (
    <>
      <Textarea
        id={id}
        data-field-path={pathKey(path)}
        rows={5}
        className="font-mono"
        value={text}
        aria-invalid={invalid ? true : undefined}
        onChange={(event) => {
          setText(event.target.value);
          try {
            change(path, JSON.parse(event.target.value));
            setInvalid(false);
          } catch {
            setInvalid(true);
          }
        }}
      />
      {invalid ? <p className="text-xs text-danger">This is not valid JSON</p> : null}
    </>
  );
}
