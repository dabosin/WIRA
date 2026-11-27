import type { JsonObject, WorkflowNode } from '@wira/contracts';
import type { FieldPath, ParameterField } from '@wira/core';
import { useMemo } from 'react';
import { applyCommand } from '../../model/commands';
import { editorIssues } from '../../model/issues';
import { defaultStep, pickableSteps } from '../../model/steps';
import { useEditorStore } from '../../store/editor-store-context';
import { encodePointer } from './codecs';
import { FieldIssues, PropertyList } from './fields';
import { ParameterContext, type ParameterContextValue } from './parameter-context';

/** Renders `field` against the draft parameters. It never dispatches; the panel applies the draft. */
export function ParameterForm({
  node,
  field,
  draft,
  onChange,
  setBlocking,
}: {
  node: WorkflowNode;
  field: ParameterField;
  draft: JsonObject;
  onChange: (path: FieldPath, value: unknown) => void;
  setBlocking: (key: string, blocking: boolean) => void;
}) {
  const document = useEditorStore((state) => state.document);
  const steps = useMemo(() => pickableSteps(document, node.id), [document, node.id]);
  const defaultPointer = useMemo(() => {
    const step = defaultStep(document, node.id);
    return step === undefined ? undefined : encodePointer(step, '');
  }, [document, node.id]);
  // The issues the draft would have once applied, so problems show before Apply.
  const issues = useMemo(() => {
    const preview = applyCommand(document, {
      type: 'updateParameters',
      nodeId: node.id,
      parameters: draft,
    });
    return editorIssues(preview).filter(
      (issue) => issue.nodeId === node.id && issue.path !== undefined,
    );
  }, [document, draft, node.id]);

  const context = useMemo<ParameterContextValue>(
    () => ({ nodeId: node.id, steps, defaultPointer, issues, change: onChange, setBlocking }),
    [steps, defaultPointer, issues, node.id, onChange, setBlocking],
  );

  if (field.kind !== 'object' || field.properties.length === 0) {
    return null;
  }

  return (
    <ParameterContext.Provider value={context}>
      <div className="flex flex-col gap-3">
        <FieldIssues path={[]} />
        <PropertyList properties={field.properties} path={[]} value={draft} />
      </div>
    </ParameterContext.Provider>
  );
}
