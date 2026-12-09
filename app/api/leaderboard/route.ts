import { NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createPublicClient, http, parseAbi } from 'viem';
import { base } from 'viem/chains';

export const dynamic = 'force-dynamic';

const BLOCKSCOUT_API = 'https://base.blockscout.com/api/v2';
const CONTRACT_ADDRESS = '0xb8c2ce84f831175136cebbfd48ce4bab9c7a6424';
const DECIMALS = 18;
const MAX_HOLDERS = 50;
const AGENT_API = 'https://lite-agent.netrumbuild.dev';
const VERSION_CONFIG = 'https://lite-node.netrumlabs.live/config.json';
// NPT 总量上限（代币合约无 cap/maxSupply 字段，沿用原项目定义）
const TOTAL_SUPPLY_CAP = 250_000_000;

const tokenAbi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function totalSupply() view returns (uint256)',
]);

const rpcClient = createPublicClient({
  chain: base,
  transport: http('https://base-rpc.publicnode.com', { timeout: 15000 }),
});

interface BlockscoutHolder {
  address: {
    hash: string;
    ens_domain_name: string | null;
  };
  value: string;
}

interface BlockscoutResponse {
  items: BlockscoutHolder[];
  next_page_params: {
    value: string;
    address_hash: string;
    items_count: number;
  } | null;
}

interface MiningInfo {
  minedNPT: number | null;
  miningStatus: string | null;
}

interface NetworkStats {
  totalNodes: number;
  activeNodes: number;
  totalMiners: number;
  activeMiners: number;
  tokenVersion: string;
  agentVersion: string;
}

async function getJson<T>(url: string, timeout = 8000): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function getMiningInfo(wallet: string): Promise<MiningInfo> {
  const url = `${AGENT_API}/user/mining/logs/status/${wallet}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await sleep(300); // 重试前短暂退避，避免撞上同一次瞬时抖动
    const data = await getJson<{
      status?: string;
      data?: { minedTokens?: number };
    }>(url);
    const minedNPT = typeof data?.data?.minedTokens === 'number' ? data.data.minedTokens : null;
    const miningStatus = data?.status ?? null;
    // 网络失败或返回空数据都视为失败，重试 1 次
    if (data && (minedNPT !== null || miningStatus !== null)) {
      return { minedNPT, miningStatus };
    }
  }
  return { minedNPT: null, miningStatus: null };
}

async function mapWithLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

let lastGoodStats: NetworkStats | null = null;

async function getNetworkStats(): Promise<NetworkStats> {
  const [sync, miners, config, health] = await Promise.all([
    getJson<{ statistics?: Record<string, number> }>(`${AGENT_API}/user/sync/stats`, 12000),
    getJson<{ statistics?: Record<string, number> }>(`${AGENT_API}/user/mining/stats`, 12000),
    getJson<{ version?: string }>(VERSION_CONFIG, 12000),
    getJson<{ version?: string }>(`${AGENT_API}/agent/health`, 12000),
  ]);
  const stats: NetworkStats = {
    totalNodes: sync?.statistics?.totalNodes ?? lastGoodStats?.totalNodes ?? 0,
    activeNodes: sync?.statistics?.activeNodes ?? lastGoodStats?.activeNodes ?? 0,
    totalMiners: miners?.statistics?.totalMiners ?? lastGoodStats?.totalMiners ?? 0,
    activeMiners: miners?.statistics?.activeMiners ?? lastGoodStats?.activeMiners ?? 0,
    tokenVersion: config?.version ?? lastGoodStats?.tokenVersion ?? '',
    agentVersion: health?.version ?? lastGoodStats?.agentVersion ?? '',
  };
  lastGoodStats = stats;
  return stats;
}

async function loadMappedHolders(): Promise<{ address: string; ensName: string | null }[]> {
  const file = path.join(process.cwd(), 'public', 'addressMappings.json');
  const raw = await readFile(file, 'utf8');
  const mapping = JSON.parse(raw) as Record<string, string>;
  return Object.entries(mapping)
    .filter(([address]) => /^0x[a-fA-F0-9]{40}$/.test(address))
    .map(([address, name]) => ({
      address,
      ensName: name.endsWith('.eth') ? name : null,
    }));
}

async function fetchHolderAddresses(): Promise<{
  holders: { address: string; ensName: string | null }[];
  source: string;
}> {
  // 优先使用 Basescan 导出的完整持币名单（已按余额降序，含 ENS 名）。
  // 余额仍由 RPC 实时查询，快照仅用于提供候选地址与域名。
  try {
    const file = path.join(process.cwd(), 'public', 'tokenHolders.json');
    const raw = await readFile(file, 'utf8');
    const list = JSON.parse(raw) as { address: string; ensName: string | null }[];
    const holders = list
      .filter((h) => /^0x[a-fA-F0-9]{40}$/.test(h.address))
      .slice(0, MAX_HOLDERS * 2) // 放宽候选池，RPC 实时排序后仍取前 MAX_HOLDERS
      .map((h) => ({ address: h.address, ensName: h.ensName }));
    if (holders.length > 0) return { holders, source: 'basescan-export' };
  } catch { /* fall through to other sources */ }

  try {
    const holders: { address: string; ensName: string | null }[] = [];
    let url: string | null = `${BLOCKSCOUT_API}/tokens/${CONTRACT_ADDRESS}/holders`;

    while (url && holders.length < MAX_HOLDERS) {
      const res = await fetch(url, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`Blockscout HTTP ${res.status}`);
      const data = (await res.json()) as BlockscoutResponse;
      for (const item of data.items) {
        holders.push({
          address: item.address.hash,
          ensName: item.address.ens_domain_name,
        });
      }
      if (data.next_page_params && holders.length < MAX_HOLDERS) {
        const { value, address_hash } = data.next_page_params;
        url = `${BLOCKSCOUT_API}/tokens/${CONTRACT_ADDRESS}/holders?value=${value}&address_hash=${address_hash}`;
      } else {
        url = null;
      }
    }
    if (holders.length > 0) {
      return { holders: holders.slice(0, MAX_HOLDERS), source: 'blockscout' };
    }
  } catch { /* Blockscout blocked or unavailable — use local mappings */ }

  return {
    holders: (await loadMappedHolders()).slice(0, MAX_HOLDERS),
    source: 'address-mappings',
  };
}

async function fetchRealBalances(
  holders: { address: string; ensName: string | null }[],
): Promise<{ address: string; balance: number; ensName: string | null }[]> {
  const contracts = holders.map((h) => ({
    address: CONTRACT_ADDRESS as `0x${string}`,
    abi: tokenAbi,
    functionName: 'balanceOf' as const,
    args: [h.address as `0x${string}`],
  }));

  const results = await rpcClient.multicall({ contracts });

  return holders.map((h, i) => {
    const result = results[i];
    const balance = result.status === 'success' && result.result !== undefined
      ? Number(result.result) / Math.pow(10, DECIMALS)
      : 0;
    return { address: h.address, balance, ensName: h.ensName };
  });
}

// 短缓存仅用于同一时段多人访问去重；过期后同步拉取新数据，
// 避免前端 30 分钟刷新时拿到 stale 数据。
const CACHE_TTL = 50_000;
let cached: { at: number; payload: unknown } | null = null;

async function buildPayload(): Promise<Record<string, unknown> | null> {
  try {
    const [{ holders, source }, stats] = await Promise.all([
      fetchHolderAddresses(),
      getNetworkStats(),
    ]);
    if (holders.length === 0) {
      return { success: true, leaderboard: [], totalHolders: 0, source, stats, totalSupplyCap: TOTAL_SUPPLY_CAP };
    }

    const withBalances = await fetchRealBalances(holders);
    withBalances.sort((a, b) => b.balance - a.balance);
    const topHolders = withBalances.slice(0, MAX_HOLDERS);

    const miningInfo = await mapWithLimit(topHolders, 16, (h) => getMiningInfo(h.address));

    const leaderboard = topHolders.map((item, index) => ({
      rank: index + 1,
      wallet: item.address,
      balance: item.balance,
      ensName: item.ensName,
      minedNPT: miningInfo[index].minedNPT,
      miningStatus: miningInfo[index].miningStatus,
    }));

    let totalSupply = 0;
    try {
      const ts = await rpcClient.readContract({
        address: CONTRACT_ADDRESS as `0x${string}`,
        abi: tokenAbi,
        functionName: 'totalSupply',
      });
      totalSupply = Number(ts) / Math.pow(10, DECIMALS);
    } catch { /* ignore */ }

    const payload = {
      success: true,
      leaderboard,
      totalHolders: leaderboard.length,
      totalSupply,
      totalSupplyCap: TOTAL_SUPPLY_CAP,
      source,
      stats,
    };
    return payload;
  } catch {
    return null;
  }
}

export async function GET() {
  if (cached && Date.now() - cached.at < CACHE_TTL) {
    return NextResponse.json(cached.payload);
  }

  const payload = await buildPayload();
  if (payload) {
    cached = { at: Date.now(), payload };
    return NextResponse.json(payload);
  }
  // 拉取失败时退回上一次缓存，保证页面不空白
  if (cached) return NextResponse.json(cached.payload);
  return NextResponse.json({
    success: false,
    message: 'Failed to load holder data, please try again later',
    leaderboard: [],
  });
}
