import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface OpenTab {
  path: string;
  label: string;
}

interface UiState {
  theme: 'dark' | 'light';
  sidebarOpen: boolean;
  mobileNavOpen: boolean;
  aiOpen: boolean;
  aiWidth: number;
  focusMode: boolean;
  paletteOpen: boolean;
  activeProductionId?: string;
  tabs: OpenTab[];
  setTheme: (t: 'dark' | 'light') => void;
  toggleSidebar: () => void;
  setMobileNav: (v: boolean) => void;
  toggleAi: (v?: boolean) => void;
  setAiWidth: (w: number) => void;
  toggleFocus: () => void;
  setPalette: (v: boolean) => void;
  setActiveProduction: (id: string) => void;
  openTab: (t: OpenTab) => void;
  closeTab: (path: string) => void;
}

/** UI preferences only (no production content) are kept in localStorage. */
export const useUi = create<UiState>()(
  persist(
    (set) => ({
      theme: 'dark',
      sidebarOpen: true,
      mobileNavOpen: false,
      aiOpen: false,
      aiWidth: 380,
      focusMode: false,
      paletteOpen: false,
      activeProductionId: undefined,
      tabs: [],
      setTheme: (theme) => set({ theme }),
      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      setMobileNav: (mobileNavOpen) => set({ mobileNavOpen }),
      toggleAi: (v) => set((s) => ({ aiOpen: v ?? !s.aiOpen })),
      setAiWidth: (aiWidth) => set({ aiWidth: Math.max(300, Math.min(720, aiWidth)) }),
      toggleFocus: () => set((s) => ({ focusMode: !s.focusMode })),
      setPalette: (paletteOpen) => set({ paletteOpen }),
      setActiveProduction: (activeProductionId) => set({ activeProductionId, tabs: [] }),
      openTab: (t) =>
        set((s) => (s.tabs.some((x) => x.path === t.path) ? s : { tabs: [...s.tabs, t].slice(-8) })),
      closeTab: (path) => set((s) => ({ tabs: s.tabs.filter((t) => t.path !== path) })),
    }),
    {
      name: 'pomrezh-ui',
      partialize: (s) => ({
        theme: s.theme,
        sidebarOpen: s.sidebarOpen,
        aiOpen: s.aiOpen,
        aiWidth: s.aiWidth,
        activeProductionId: s.activeProductionId,
        tabs: s.tabs,
      }),
    },
  ),
);
