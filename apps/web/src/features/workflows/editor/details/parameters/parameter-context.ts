import { pathKey, type FieldPath } from '@wira/core';
import { createContext, useContext, useEffect } from 'react';
import type { AncestorOption } from '../../model/ancestors';
import type { EditorIssue } from '../../model/issues';

export interface ParameterContextValue {
  nodeId: string;
  /** Nodes upstream of this one in the applied document: what a pointer may refer to. */
  ancestors: AncestorOption[];
  /** The draft's issues for this node that have a path. */
  issues: EditorIssue[];
  /** Writes `value` at `path` of the draft parameters; `undefined` removes the key. */
  change: (path: FieldPath, value: unknown) => void;
  /** Marks a widget that holds text it cannot write; any blocking widget disables Apply. */
  setBlocking: (key: string, blocking: boolean) => void;
}

export const ParameterContext = createContext<ParameterContextValue | null>(null);

export function useParameterContext(): ParameterContextValue {
  const context = useContext(ParameterContext);
  if (!context) throw new Error('useParameterContext must be used inside ParameterForm');
  return context;
}

/** Registers the widget at `path` as blocking while `blocking` is true and it is mounted. */
export function useBlocking(path: FieldPath, blocking: boolean): void {
  const { setBlocking } = useParameterContext();
  const key = pathKey(path);
  useEffect(() => {
    if (!blocking) return;
    setBlocking(key, true);
    return () => setBlocking(key, false);
  }, [blocking, key, setBlocking]);
}
