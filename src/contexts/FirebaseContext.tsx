import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ensureWorkspaceSeeded } from '../services/firestoreService.ts';

interface FirebaseContextValue {
  workspaceReady: boolean;
  initError: string | null;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    ensureWorkspaceSeeded()
      .then(() => {
        if (!cancelled) {
          setWorkspaceReady(true);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setInitError(
            err instanceof Error ? err.message : '無法連線至 Firebase 雲端資料庫，請稍後再試'
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <FirebaseContext.Provider value={{ workspaceReady, initError }}>
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebaseWorkspace(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebaseWorkspace 必須在 FirebaseProvider 內使用');
  }
  return ctx;
}
