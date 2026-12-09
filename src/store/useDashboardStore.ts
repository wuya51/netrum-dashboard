import { create } from 'zustand';
import { NetrumAPI, MiningResult, LeaderboardEntry, NetworkStats } from '../api/netrumApi';
import { saveAddressMapping, getNodeIdByAddress } from '../utils/addressMapping';

interface DashboardState {
  result: MiningResult | null;
  searchQuery: string;
  leaderboard: LeaderboardEntry[];
  totalSupply: number;
  totalSupplyCap: number;
  networkStats: NetworkStats | null;
  loading: boolean;
  loadingLeaderboard: boolean;
  error: string | null;
  leaderboardError: string | null;

  search: (query: string) => Promise<void>;
  setSearchQuery: (query: string) => void;
  loadLeaderboard: () => Promise<void>;
  clearError: () => void;
}

export const useDashboardStore = create<DashboardState>((set) => ({
  result: null,
  searchQuery: '',
  leaderboard: [],
  totalSupply: 0,
  totalSupplyCap: 0,
  networkStats: null,
  loading: false,
  loadingLeaderboard: false,
  error: null,
  leaderboardError: null,

  clearError: () => set({ error: null }),

  setSearchQuery: (query: string) => set({ searchQuery: query }),

  search: async (query: string) => {
    const trimmed = query.trim();
    set({ loading: true, error: null, result: null, searchQuery: trimmed });

    try {
      const data = await NetrumAPI.search(trimmed);
      if (data.success) {
        if (data.wallet && data.nodeId && !getNodeIdByAddress(data.wallet)) {
          saveAddressMapping(data.wallet, data.nodeId);
        }
        set({ result: data, loading: false });
      } else {
        set({ error: data.message || 'No data found', loading: false, result: null });
      }
    } catch {
      set({ error: 'Network request failed, please try again', loading: false, result: null });
    }
  },

  loadLeaderboard: async () => {
    set({ loadingLeaderboard: true, leaderboardError: null });
    try {
      const data = await NetrumAPI.getLeaderboard();
      if (data.success) {
        for (const entry of data.leaderboard) {
          if (entry.ensName && !getNodeIdByAddress(entry.wallet)) {
            saveAddressMapping(entry.wallet, entry.ensName);
          }
        }
        set({
          leaderboard: data.leaderboard,
          totalSupply: data.totalSupply || 0,
          totalSupplyCap: data.totalSupplyCap || 0,
          networkStats: data.stats ?? null,
          loadingLeaderboard: false,
        });
      } else {
        set({ leaderboardError: data.message || 'Failed to load leaderboard', loadingLeaderboard: false });
      }
    } catch {
      set({ leaderboardError: 'Failed to load leaderboard', loadingLeaderboard: false });
    }
  },

}));