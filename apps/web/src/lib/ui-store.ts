'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * Global UI-only state. Never put API data here: server state belongs to
 * TanStack Query, whose keys are scoped per organization.
 */
interface UiState {
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  toggleSidebar(): void;
  setMobileNavOpen(open: boolean): void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      mobileNavOpen: false,
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
    }),
    {
      name: 'supportdesk-ui',
      partialize: (state) => ({ sidebarCollapsed: state.sidebarCollapsed }),
      // Rehydrated after mount (see Providers) so server and client markup match.
      skipHydration: true,
    },
  ),
);
