export interface MiningResult {
  success: boolean;
  nodeId?: string;
  wallet?: string;
  nodeStatus?: string;
  isActive?: boolean;
  isOnline?: boolean;
  speedPerSec?: string;
  speedNPT?: number;
  minedTokens?: string;
  minedNPT?: number;
  percentComplete?: string;
  percentNPT?: number;
  tokenBalance?: number;
  message?: string;
}

export interface LeaderboardEntry {
  rank: number;
  wallet: string;
  balance: number;
  ensName: string | null;
  minedNPT?: number | null;
  miningStatus?: string | null;
}

export interface NetworkStats {
  totalNodes: number;
  activeNodes: number;
  totalMiners: number;
  activeMiners: number;
  tokenVersion: string;
  agentVersion: string;
}

export interface LeaderboardResponse {
  success: boolean;
  message?: string;
  leaderboard: LeaderboardEntry[];
  totalHolders?: number;
  totalSupply?: number;
  totalSupplyCap?: number;
  source?: string;
  stats?: NetworkStats;
}

export const NetrumAPI = {
  search: async (query: string): Promise<MiningResult> => {
    const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
    return res.json();
  },

  getLeaderboard: async (): Promise<LeaderboardResponse> => {
    const res = await fetch('/api/leaderboard');
    return res.json();
  },

};