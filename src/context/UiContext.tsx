import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { QuickAddKind } from '@/layouts/parts/QuickAddModal';

const COLLAPSE_KEY = 'crm.sidebarCollapsed';

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

interface UiApi {
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  mobileNavOpen: boolean;
  openMobileNav: () => void;
  closeMobileNav: () => void;
  quickAdd: { open: boolean; kind: QuickAddKind; date?: string };
  /** date (yyyy-mm-dd): starts a new task or appointment on that day. */
  openQuickAdd: (kind?: QuickAddKind, opts?: { date?: string }) => void;
  closeQuickAdd: () => void;
}

const UiContext = createContext<UiApi | null>(null);

/** Shell-level UI state only (sidebar, mobile drawer, Quick Add). Server data lives in TanStack Query. */
export function UiProvider({ children }: { children: ReactNode }) {
  const [sidebarCollapsed, setCollapsed] = useState(readCollapsed);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [quickAdd, setQuickAdd] = useState<{ open: boolean; kind: QuickAddKind; date?: string }>({ open: false, kind: 'client' });

  const toggleSidebar = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* storage unavailable: preference simply isn't remembered */
      }
      return !c;
    });
  }, []);

  const value = useMemo<UiApi>(
    () => ({
      sidebarCollapsed,
      toggleSidebar,
      mobileNavOpen,
      openMobileNav: () => setMobileNavOpen(true),
      closeMobileNav: () => setMobileNavOpen(false),
      quickAdd,
      openQuickAdd: (kind = 'client', opts) => setQuickAdd({ open: true, kind, date: opts?.date }),
      closeQuickAdd: () => setQuickAdd((q) => ({ ...q, open: false })),
    }),
    [sidebarCollapsed, toggleSidebar, mobileNavOpen, quickAdd],
  );

  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function useUi() {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error('useUi must be used inside UiProvider');
  return ctx;
}
