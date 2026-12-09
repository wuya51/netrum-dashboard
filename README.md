# Netrum Dashboard

A dashboard for monitoring Netrum NPT mining nodes — check mining speed, view mining progress, and browse the NPT holder leaderboard with real-time on-chain data.

## Features

- **Node Search** — Search by Node ID (e.g. `netrum.lite.name.base.eth`) or wallet address (`0x...`) to view real-time mining status and token balance
- **NPT Leaderboard** — Real-time on-chain NPT holder rankings via Base RPC Multicall (no stale third-party cache), with per-row mined amount and online status
- **Network Overview** — Global stats above the leaderboard: active/total nodes, active/total miners, NPT supply (minted / 250M cap + progress), node version and agent version
- **Click to Search** — Click any wallet address in the leaderboard to instantly view its mining details
- **Auto Resolution** — Short names like `name.base.eth` auto-resolve to `netrum.lite.name.base.eth`
- **ENS Reverse Lookup** — Resolve wallet addresses via ENS CCIP-Read
- **Auto Refresh** — Leaderboard refreshes every 30 minutes with a live countdown; manual refresh resets the timer

## Tech Stack

- [Next.js 14](https://nextjs.org/) (App Router)
- [TypeScript](https://www.typescriptlang.org/)
- [Tailwind CSS](https://tailwindcss.com/)
- [Zustand](https://zustand-demo.pmnd.rs/) — State management
- [Viem](https://viem.sh/) — Base chain RPC (Multicall batch balance queries, ENS resolution)

## Getting Started

```bash
# Install dependencies
npm install

# Configure API base URL
echo 'NEXT_PUBLIC_API_BASE=https://lite-agent.netrumbuild.dev' > .env.local

# Start dev server
npm run dev
```

Open [http://localhost:3030](http://localhost:3030) in your browser.

## Install a Netrum Lite Node (v4)

The dashboard reads data from the Netrum Lite Agent API. To run your own node:

```bash
curl -sSL https://lite-node.netrumlabs.live/linux/install.sh | bash
```

Requirements: Ubuntu/Debian, non-root user, Python 3.10+, 4 GB RAM, 50 GB free disk, x86_64 or arm64.

After installation:

```bash
netrum-agent-setup   # setup menu
netrum-agent         # start agent
```

The node package version and download are managed by `https://lite-node.netrumlabs.live/config.json`.

## Data Sources

| Data | Source |
|------|--------|
| Node mining status, mined amount, active nodes/miners | `https://lite-agent.netrumbuild.dev` (Lite Agent API) |
| Node version (`v4.0.1`) | `https://lite-node.netrumlabs.live/config.json` |
| Agent version (`1.0.0`) | `https://lite-agent.netrumbuild.dev/agent/health` |
| NPT balances, minted supply, holders | Base chain RPC (`https://base-rpc.publicnode.com`) via Viem Multicall |
| NPT total supply cap (250M) | Constant in the project — the token contract has no `cap()`/`maxSupply()` method |

All calls are proxied through Next.js API Routes to avoid CORS and hide upstream details.

## Deploy to Vercel

1. Push this repo to GitHub
2. Import the repo in [Vercel](https://vercel.com)
3. Add environment variable: `NEXT_PUBLIC_API_BASE=https://lite-agent.netrumbuild.dev`
4. Deploy

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `NEXT_PUBLIC_API_BASE` | Netrum Lite Agent API base URL | `https://lite-agent.netrumbuild.dev` |

## API Routes

All external API calls go through Next.js API Routes (proxy) to avoid CORS issues:

- `GET /api/search?q=<nodeId or wallet>` — Search node mining status + real-time token balance
- `GET /api/leaderboard` — Real-time on-chain NPT holder leaderboard (RPC Multicall), each row includes `minedNPT` and `miningStatus`; response also includes `stats` (network overview), `totalSupply` and `totalSupplyCap`. Results are cached briefly (50s) to dedupe concurrent requests.

## License

MIT