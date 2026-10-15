import { Warning, X } from '@phosphor-icons/react';
import type { JsonObject, NodeDefinition, WorkflowNode } from '@wira/contracts';
import { fieldsOf, isRecord, jsonEqual, pathKey, setAtPath, type FieldPath } from '@wira/core';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Button } from '../../../../components/ui/button';
import { Input } from '../../../../components/ui/input';
import { cn } from '../../../../lib/cn';
import { getNodePresentation } from '../catalog';
import { isParameterIssue } from '../model/issues';
import { findDefinition } from '../model/node-specs';
import { useEditorStore } from '../store/editor-store-context';
import { ParameterForm } from './parameters/parameter-form';

export function NodeDetailsPanel() {
  const node = useEditorStore((state) =>
    state.document.graph.nodes.find((item) => item.id === state.ui.selectedNodeId),
  );
  // Undo and redo bump the epoch: an unapplied draft starts again from the document.
  const epoch = useEditorStore((state) => state.historyEpoch);
  return node ? <NodeDetails key={`${node.id}:${epoch}`} node={node} /> : null;
}

function NodeDetails({ node }: { node: WorkflowNode }) {
  const selectNode = useEditorStore((state) => state.selectNode);
  const issues = useEditorStore((state) => state.issues);
  const nodeIssues = useMemo(
    () => issues.filter((issue) => issue.nodeId === node.id && !isParameterIssue(issue)),
    [issues, node.id],
  );
  const definition = findDefinition(node.type, node.typeVersion);
  const { label, description, icon: Icon } = getNodePresentation(node.type);

  const summary = (
    <>
      <p className="text-sm text-label-secondary">{description}</p>
      {nodeIssues.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {nodeIssues.map((issue, index) => (
            <li
              key={`${issue.code}:${index}`}
              className={cn(
                'flex items-start gap-2 text-xs',
                issue.severity === 'error' ? 'text-danger' : 'text-warning',
              )}
            >
              <Warning className="mt-0.5 size-3.5 shrink-0" weight="fill" aria-hidden="true" />
              {issue.text}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );

  return (
    <aside
      aria-label="Node details"
      className="flex w-80 shrink-0 flex-col gap-4 overflow-y-auto border-l border-stroke bg-surface-raised p-4"
    >
      <div className="flex items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent-muted text-accent">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{node.name ?? label}</h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close details"
          onClick={() => selectNode(null)}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>

      {definition ? (
        <NodeForm node={node} definition={definition} placeholder={label}>
          {summary}
        </NodeForm>
      ) : (
        <>
          {summary}
          <div className="flex flex-col gap-2">
            <p className="text-sm text-label-secondary">
              This node type isn't available, so its parameters can't be edited.
            </p>
            <pre className="overflow-x-auto rounded-control bg-surface-muted p-3 font-mono text-xs">
              {JSON.stringify(node.parameters, null, 2)}
            </pre>
          </div>
        </>
      )}

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-label-tertiary">Type</dt>
        <dd className="font-mono">{node.type}</dd>
        <dt className="text-label-tertiary">ID</dt>
        <dd className="truncate font-mono">{node.id}</dd>
      </dl>
    </aside>
  );
}

/** The node's name and parameters as a local draft; Apply commits it, Revert drops it. */
function NodeForm({
  node,
  definition,
  placeholder,
  children,
}: {
  node: WorkflowNode;
  definition: NodeDefinition;
  placeholder: string;
  /** Shown between the name and the parameters. */
  children: ReactNode;
}) {
  const dispatch = useEditorStore((state) => state.dispatch);
  const nameId = useId();
  const [name, setName] = useState(node.name ?? '');
  const [parameters, setParameters] = useState<JsonObject>(node.parameters);
  const [blocking, setBlockingKeys] = useState<ReadonlySet<string>>(() => new Set());
  // Revert remounts the widgets, which drops their local text and their blocking state.
  const [revision, setRevision] = useState(0);

  const change = useCallback((path: FieldPath, value: unknown) => {
    setParameters((current) => {
      const next = setAtPath(current, path, value);
      return isRecord(next) ? (next as JsonObject) : current;
    });
  }, []);

  const setBlocking = useCallback((key: string, value: boolean) => {
    setBlockingKeys((current) => {
      if (current.has(key) === value) return current;
      const next = new Set(current);
      if (value) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const trimmedName = name.trim();
  const nameChanged = trimmedName !== (node.name ?? '');
  const parametersChanged = !jsonEqual(parameters, node.parameters);
  const dirty = nameChanged || parametersChanged;
  const canApply = dirty && blocking.size === 0;

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canApply) return;
    if (nameChanged) dispatch({ type: 'renameNode', nodeId: node.id, name: trimmedName });
    if (parametersChanged) {
      dispatch({ type: 'updateParameters', nodeId: node.id, parameters });
    }
    setName(trimmedName);
  }

  function revert() {
    setName(node.name ?? '');
    setParameters(node.parameters);
    setRevision((current) => current + 1);
  }

  return (
    <form onSubmit={apply} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={nameId} className="text-xs font-semibold text-label-secondary">
          Name
        </label>
        <Input
          id={nameId}
          value={name}
          placeholder={placeholder}
          onChange={(event) => setName(event.target.value)}
        />
      </div>

      {children}

      <ParametersSection
        key={revision}
        node={node}
        definition={definition}
        draft={parameters}
        onChange={change}
        setBlocking={setBlocking}
      />

      <div className="flex items-center gap-2 border-t border-stroke pt-3">
        <Button type="submit" size="sm" disabled={!canApply}>
          Apply
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!dirty && blocking.size === 0}
          onClick={revert}
        >
          Revert
        </Button>
        <p role="status" className="ml-auto text-xs text-label-tertiary">
          {blocking.size > 0
            ? 'Fix the marked fields to apply'
            : dirty
              ? 'Unapplied changes'
              : null}
        </p>
      </div>
    </form>
  );
}

function ParametersSection({
  node,
  definition,
  draft,
  onChange,
  setBlocking,
}: {
  node: WorkflowNode;
  definition: NodeDefinition;
  draft: JsonObject;
  onChange: (path: FieldPath, value: unknown) => void;
  setBlocking: (key: string, blocking: boolean) => void;
}) {
  const focusField = useEditorStore((state) => state.ui.focusField);
  const clearFocusField = useEditorStore((state) => state.clearFocusField);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!focusField || focusField.nodeId !== node.id || !root.current) return;
    const elements = Array.from(root.current.querySelectorAll<HTMLElement>('[data-field-path]'));
    // The exact field if it is drawn, otherwise the closest field above it.
    for (let length = focusField.path.length; length >= 1; length -= 1) {
      const key = pathKey(focusField.path.slice(0, length));
      const target = elements.find((element) => element.dataset.fieldPath === key);
      if (target) {
        target.scrollIntoView?.({ block: 'nearest' });
        target.focus();
        break;
      }
    }
    clearFocusField();
  }, [clearFocusField, focusField, node.id]);

  return (
    <div ref={root}>
      <ParameterForm
        node={node}
        field={fieldsOf(definition)}
        draft={draft}
        onChange={onChange}
        setBlocking={setBlocking}
      />
    </div>
  );
}
