import { Plus, Trash } from '@phosphor-icons/react';
import {
  humanize,
  initialValue,
  isRecord,
  itemLabel,
  pathKey,
  samePath,
  singular,
  type FieldOfKind,
  type FieldPath,
  type ParameterField,
  type Property,
} from '@wira/core';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '../../../../../components/ui/button';
import { Input } from '../../../../../components/ui/input';
import { Select } from '../../../../../components/ui/select';
import { cn } from '../../../../../lib/cn';
import { fieldMessage } from '../../model/issues';
import {
  BooleanInput,
  EnumInput,
  JsonInput,
  NumberInput,
  PointerInput,
  StringInput,
  UnsupportedInput,
} from './inputs';
import { useBlocking, useParameterContext } from './parameter-context';

export function FieldIssues({ path }: { path: FieldPath }) {
  const { issues } = useParameterContext();
  return (
    <>
      {issues
        .filter((issue) => samePath(issue.path ?? [], path))
        .map((issue, index) => (
          <p
            key={`${issue.code}:${index}`}
            className={cn('text-xs', issue.severity === 'error' ? 'text-danger' : 'text-warning')}
          >
            {fieldMessage(issue)}
          </p>
        ))}
    </>
  );
}

function FieldShell({
  label,
  hideLabel = false,
  description,
  path,
  children,
}: {
  label: string;
  hideLabel?: boolean;
  description?: string | undefined;
  path: FieldPath;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={id}
        className={cn('text-xs font-semibold text-label-secondary', hideLabel && 'sr-only')}
      >
        {label}
      </label>
      {children(id)}
      {description ? <p className="text-xs text-label-tertiary">{description}</p> : null}
      <FieldIssues path={path} />
    </div>
  );
}

interface FieldViewProps {
  field: ParameterField;
  path: FieldPath;
  value: unknown;
  label: string;
  /** The label stays for screen readers. */
  hideLabel?: boolean;
}

export function FieldView({ field, path, value, label, hideLabel = false }: FieldViewProps) {
  switch (field.kind) {
    case 'object':
      return (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-xs font-semibold text-label-secondary">{label}</legend>
          <PropertyList properties={field.properties} path={path} value={value} />
        </fieldset>
      );
    case 'union':
      return <UnionField field={field} path={path} value={value} />;
    case 'array':
      // Items the form cannot seed (a list of plain values has no starting item) are edited as raw JSON.
      return initialValue(field.item) === undefined ? (
        <FieldShell label={label} hideLabel={hideLabel} description={field.description} path={path}>
          {(id) => <UnsupportedInput id={id} path={path} value={value} />}
        </FieldShell>
      ) : (
        <ArrayField field={field} path={path} value={value} label={label} />
      );
    case 'map':
      return <MapField field={field} path={path} value={value} label={label} />;
    default:
      return (
        <FieldShell label={label} hideLabel={hideLabel} description={field.description} path={path}>
          {(id) => <ScalarInput id={id} field={field} path={path} value={value} label={label} />}
        </FieldShell>
      );
  }
}

function ScalarInput({
  id,
  field,
  path,
  value,
  label,
}: {
  id: string;
  field: ParameterField;
  path: FieldPath;
  value: unknown;
  label: string;
}) {
  switch (field.kind) {
    case 'string':
      return <StringInput id={id} path={path} value={value} />;
    case 'number':
      return <NumberInput id={id} path={path} value={value} integer={false} />;
    case 'integer':
      return <NumberInput id={id} path={path} value={value} integer />;
    case 'boolean':
      return <BooleanInput id={id} path={path} value={value} />;
    case 'enum':
      return <EnumInput id={id} path={path} value={value} options={field.options} />;
    case 'pointer':
      return <PointerInput id={id} path={path} value={value} label={label} />;
    case 'json':
      return <JsonInput id={id} path={path} value={value} />;
    default:
      return <UnsupportedInput id={id} path={path} value={value} />;
  }
}

export function PropertyList({
  properties,
  path,
  value,
}: {
  properties: Property[];
  path: FieldPath;
  value: unknown;
}) {
  const record = isRecord(value) ? value : {};
  return (
    <div className="flex flex-col gap-3">
      {properties.map((property) => (
        <FieldView
          key={property.key}
          field={property.field}
          path={[...path, property.key]}
          value={Object.hasOwn(record, property.key) ? record[property.key] : undefined}
          label={property.field.title ?? humanize(property.key)}
        />
      ))}
    </div>
  );
}

/** What fills an array item or a map value: no label of its own. */
function FieldBody({
  field,
  path,
  value,
}: {
  field: ParameterField;
  path: FieldPath;
  value: unknown;
}) {
  if (field.kind === 'object') {
    return <PropertyList properties={field.properties} path={path} value={value} />;
  }
  if (field.kind === 'union') return <UnionField field={field} path={path} value={value} />;
  return <FieldView field={field} path={path} value={value} label="Value" hideLabel />;
}

function ArrayField({
  field,
  path,
  value,
  label,
}: {
  field: FieldOfKind<'array'>;
  path: FieldPath;
  value: unknown;
  label: string;
}) {
  const { change, defaultPointer } = useParameterContext();
  const items: unknown[] = Array.isArray(value) ? value : [];
  // Stable ids: a removed item must not hand its local text drafts to the next one.
  const [ids, setIds] = useState(() => items.map(() => crypto.randomUUID()));

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-xs font-semibold text-label-secondary">{label}</legend>
      {items.map((item, index) => {
        const name = itemLabel(field.title, index);
        return (
          <div
            key={ids[index] ?? index}
            className="flex flex-col gap-3 rounded-control border border-stroke p-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-label-secondary">{name}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${name}`}
                className="size-7"
                onClick={() => {
                  setIds(ids.filter((_, position) => position !== index));
                  change(
                    path,
                    items.filter((_, position) => position !== index),
                  );
                }}
              >
                <Trash className="size-4" aria-hidden="true" />
              </Button>
            </div>
            <FieldBody field={field.item} path={[...path, index]} value={item} />
          </div>
        );
      })}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        onClick={() => {
          setIds([...ids, crypto.randomUUID()]);
          change(path, [...items, initialValue(field.item, defaultPointer)]);
        }}
      >
        <Plus className="size-4" aria-hidden="true" />
        Add {singular(field.title)}
      </Button>
      <FieldIssues path={path} />
    </fieldset>
  );
}

interface Row {
  id: string;
  /** What is typed in the name box. */
  key: string;
  /** The last name typed that no other row uses: the key the value is (or will be) stored under. */
  saved?: string;
  /** The value of a stored row whose name was cleared, put back when it is named again. */
  held?: { value: unknown } | undefined;
}

function MapField({
  field,
  path,
  value,
  label,
}: {
  field: FieldOfKind<'map'>;
  path: FieldPath;
  value: unknown;
  label: string;
}) {
  const { change, defaultPointer } = useParameterContext();
  const record = isRecord(value) ? value : {};
  const [rows, setRows] = useState<Row[]>(() =>
    Object.keys(record).map((key) => ({ id: crypto.randomUUID(), key, saved: key })),
  );

  const storedKey = (row: Row) =>
    row.saved !== undefined && Object.hasOwn(record, row.saved) ? row.saved : undefined;
  const clashes = (row: Row, key: string) =>
    key === '' ||
    rows.some((other) => other.id !== row.id && (other.key === key || other.saved === key));
  const isDuplicate = (row: Row) =>
    row.key !== '' && row.key !== row.saved && clashes(row, row.key);
  useBlocking(path, rows.some(isDuplicate));

  function rename(row: Row, next: string) {
    if (next === '') {
      // An unnamed row stores nothing: its old key leaves the draft, and its value waits in the row.
      const from = storedKey(row);
      if (from !== undefined) {
        change(path, Object.fromEntries(Object.entries(record).filter(([key]) => key !== from)));
      }
      setRows(
        rows.map((other) =>
          other.id === row.id
            ? {
                id: row.id,
                key: '',
                ...(from !== undefined ? { held: { value: record[from] } } : { held: row.held }),
              }
            : other,
        ),
      );
      return;
    }
    if (clashes(row, next)) {
      setRows(rows.map((other) => (other.id === row.id ? { ...other, key: next } : other)));
      return;
    }
    const from = storedKey(row);
    if (from !== undefined && from !== next) {
      change(
        path,
        Object.fromEntries(
          Object.entries(record).map(([key, item]) => [key === from ? next : key, item]),
        ),
      );
    } else if (from === undefined && row.held) {
      change(path, { ...record, [next]: row.held.value });
    } else if (from === undefined) {
      const seed = initialValue(field.value, defaultPointer);
      if (seed !== undefined) change(path, { ...record, [next]: seed });
    }
    setRows(
      rows.map((other) => (other.id === row.id ? { id: row.id, key: next, saved: next } : other)),
    );
  }

  function remove(row: Row) {
    setRows(rows.filter((other) => other.id !== row.id));
    const from = storedKey(row);
    if (from !== undefined) {
      change(path, Object.fromEntries(Object.entries(record).filter(([key]) => key !== from)));
    }
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-xs font-semibold text-label-secondary">{label}</legend>
      {field.description ? (
        <p className="text-xs text-label-tertiary">{field.description}</p>
      ) : null}
      {rows.map((row, index) => {
        const empty = row.key === '';
        const duplicate = isDuplicate(row);
        return (
          <div
            key={row.id}
            className="flex flex-col gap-2 rounded-control border border-stroke p-3"
          >
            <div className="flex items-center gap-2">
              <Input
                aria-label={`${label} name ${index + 1}`}
                placeholder="Name"
                value={row.key}
                aria-invalid={duplicate ? true : undefined}
                onChange={(event) => rename(row, event.target.value)}
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${row.key || `field ${index + 1}`}`}
                className="size-7 shrink-0"
                onClick={() => remove(row)}
              >
                <Trash className="size-4" aria-hidden="true" />
              </Button>
            </div>
            {empty ? (
              <p className="text-xs text-label-tertiary">Name this field first</p>
            ) : duplicate ? (
              <p className="text-xs text-danger">Name already used</p>
            ) : (
              <FieldView
                field={field.value}
                path={[...path, row.key]}
                value={Object.hasOwn(record, row.key) ? record[row.key] : undefined}
                label={`${row.key} value`}
                hideLabel
              />
            )}
          </div>
        );
      })}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        onClick={() => setRows([...rows, { id: crypto.randomUUID(), key: '' }])}
      >
        <Plus className="size-4" aria-hidden="true" />
        Add field
      </Button>
      <FieldIssues path={path} />
    </fieldset>
  );
}

/** A choice (the discriminator) that decides which other fields the object has. */
function UnionField({
  field,
  path,
  value,
}: {
  field: FieldOfKind<'union'>;
  path: FieldPath;
  value: unknown;
}) {
  const { change, defaultPointer } = useParameterContext();
  const record = isRecord(value) ? value : {};
  const raw = record[field.discriminator];
  const chosen = typeof raw === 'string' ? raw : '';
  const variant = field.variants.find((item) => item.values.includes(chosen));
  const discriminatorPath = [...path, field.discriminator];

  function choose(next: string) {
    const target = field.variants.find((item) => item.values.includes(next));
    const kept: Record<string, unknown> = {};
    for (const property of target?.properties ?? []) {
      if (Object.hasOwn(record, property.key)) {
        kept[property.key] = record[property.key];
        continue;
      }
      const seed = property.required
        ? initialValue(property.field, defaultPointer)
        : property.field.default;
      if (seed !== undefined) kept[property.key] = seed;
    }
    change(path, { [field.discriminator]: next, ...kept });
  }

  return (
    <div className="flex flex-col gap-3">
      <FieldShell
        label={field.discriminatorTitle ?? humanize(field.discriminator)}
        path={discriminatorPath}
      >
        {(id) => (
          <Select
            id={id}
            data-field-path={pathKey(discriminatorPath)}
            value={variant ? chosen : ''}
            onChange={(event) => choose(event.target.value)}
          >
            {variant ? null : <option value="">Select…</option>}
            {field.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        )}
      </FieldShell>
      {variant ? <PropertyList properties={variant.properties} path={path} value={record} /> : null}
    </div>
  );
}
