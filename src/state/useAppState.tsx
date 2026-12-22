import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { appReducer, type AppAction } from './reducer.ts';
import { STORAGE_KEY, createDefaultState, type AppStateV2 } from './schema.ts';
import { clearAppState, loadAppState, saveAppState, type LoadStateResult } from './storage.ts';

interface AppStateContextValue {
  state: AppStateV2;
  dispatch: (action: AppAction) => void;
  storageError: string | null;
  dismissStorageError: () => void;
  externalUpdateNotice: boolean;
  dismissExternalUpdateNotice: () => void;
  loadIssue: Exclude<LoadStateResult, { status: 'ok' } | { status: 'empty' }> | null;
  resetFromCorruptState: () => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const initialLoadRef = useRef<LoadStateResult | null>(null);
  if (initialLoadRef.current === null) {
    initialLoadRef.current = loadAppState();
  }
  const initialLoad = initialLoadRef.current;

  const [state, setState] = useState<AppStateV2>(() =>
    initialLoad.status === 'ok' ||
    initialLoad.status === 'empty' ||
    initialLoad.status === 'storage_unavailable'
      ? initialLoad.state
      : createDefaultState(),
  );
  const stateRef = useRef<AppStateV2>(state);

  const [storageError, setStorageError] = useState<string | null>(
    initialLoad.status === 'storage_unavailable' ? initialLoad.message : null,
  );
  const [externalUpdateNotice, setExternalUpdateNotice] = useState(false);
  const [loadIssue, setLoadIssue] = useState<Exclude<
    LoadStateResult,
    { status: 'ok' } | { status: 'empty' }
  > | null>(() =>
    initialLoad.status === 'corrupt' || initialLoad.status === 'future_version'
      ? initialLoad
      : null,
  );

  // Persist upgraded v2 schema immediately after migrating a v1 payload.
  useEffect(() => {
    if (initialLoad.status === 'ok' && initialLoad.migratedFromV1) {
      const saveResult = saveAppState(stateRef.current);
      if (!saveResult.ok) {
        setStorageError(saveResult.error);
      }
    }
  }, [initialLoad]);

  // Keep reducer pure (StrictMode-safe) while writing synchronously to localStorage on every action.
  const dispatch = useCallback((action: AppAction) => {
    const next = appReducer(stateRef.current, action);
    if (next === stateRef.current) return;
    stateRef.current = next;
    if (action.type === 'RESET_ALL_DATA') {
      clearAppState();
      setStorageError(null);
      setLoadIssue(null);
    } else {
      const saveResult = saveAppState(next);
      if (!saveResult.ok) {
        setStorageError(saveResult.error);
      } else {
        setStorageError(null);
      }
    }
    setState(next);
  }, []);

  const resetFromCorruptState = useCallback(() => {
    clearAppState();
    const fresh = createDefaultState();
    stateRef.current = fresh;
    setState(fresh);
    setLoadIssue(null);
    setStorageError(null);
  }, []);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      const reloaded = loadAppState();
      if (reloaded.status === 'ok' || reloaded.status === 'empty') {
        stateRef.current = reloaded.state;
        setState(reloaded.state);
        setExternalUpdateNotice(true);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  return (
    <AppStateContext.Provider
      value={{
        state,
        dispatch,
        storageError,
        dismissStorageError: () => setStorageError(null),
        externalUpdateNotice,
        dismissExternalUpdateNotice: () => setExternalUpdateNotice(false),
        loadIssue,
        resetFromCorruptState,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used inside AppStateProvider');
  }
  return ctx;
}
