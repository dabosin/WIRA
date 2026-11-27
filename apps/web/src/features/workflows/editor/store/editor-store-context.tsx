import { createContext, useContext, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import {
  createEditorStore,
  type EditorDeps,
  type EditorSnapshot,
  type EditorState,
  type EditorStore,
} from './editor-store';

const EditorStoreContext = createContext<EditorStore | null>(null);

/** Creates the store once per mount; remount (with a `key`) to load another workflow. */
export function EditorStoreProvider({
  initial,
  deps,
  children,
}: {
  initial: EditorSnapshot;
  deps: EditorDeps;
  children: ReactNode;
}) {
  const [store] = useState(() => createEditorStore(initial, deps));
  return <EditorStoreContext.Provider value={store}>{children}</EditorStoreContext.Provider>;
}

export function useEditorStoreApi(): EditorStore {
  const store = useContext(EditorStoreContext);
  if (!store) throw new Error('useEditorStoreApi must be used inside EditorStoreProvider');
  return store;
}

export function useEditorStore<T>(selector: (state: EditorState) => T): T {
  return useStore(useEditorStoreApi(), selector);
}
