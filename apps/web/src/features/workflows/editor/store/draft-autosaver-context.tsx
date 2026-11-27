import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { DraftAutosaver, SaveStatus } from '../../repository/draft-autosaver';

const DraftAutosaverContext = createContext<DraftAutosaver | null>(null);

export function DraftAutosaverProvider({
  saver,
  children,
}: {
  saver: DraftAutosaver;
  children: ReactNode;
}) {
  return <DraftAutosaverContext.Provider value={saver}>{children}</DraftAutosaverContext.Provider>;
}

export function useDraftAutosaver(): DraftAutosaver {
  const saver = useContext(DraftAutosaverContext);
  if (!saver) throw new Error('useDraftAutosaver must be used inside DraftAutosaverProvider');
  return saver;
}

export function useSaveStatus(): SaveStatus {
  const saver = useDraftAutosaver();
  return useSyncExternalStore(saver.subscribe, saver.getStatus);
}
