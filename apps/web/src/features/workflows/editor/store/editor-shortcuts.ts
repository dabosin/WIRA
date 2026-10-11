import { useEffect } from 'react';
import { useEditorStoreApi } from './editor-store-context';

type ShortcutEvent = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>;

export function shortcutFor(event: ShortcutEvent): 'undo' | 'redo' | null {
  if (event.altKey || !(event.metaKey || event.ctrlKey)) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && event.ctrlKey && !event.metaKey) return 'redo';
  return null;
}

export function isTextInput(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

export function useEditorShortcuts(): void {
  const store = useEditorStoreApi();

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isTextInput(event.target)) return;
      const action = shortcutFor(event);
      if (!action) return;
      // A modal dialog is open: undoing the document underneath it would be surprising.
      if (store.getState().ui.pendingDeleteNodeId !== null) return;
      event.preventDefault();
      store.getState()[action]();
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [store]);
}
