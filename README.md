StratoPilot (MVP)

An intent-driven, AI-assisted PaaS prototype you can run locally. It simulates multi-region deployments, observability, and approvals with a lightweight API, CLI, and dashboard.

What’s included
- apps/api: Node.js API server (Express) with simulated deployments, WebSocket logs, and SQLite storage
- apps/web: React + Vite dashboard to view repos and deployments
- packages/cli: CLI to init intents and trigger deployments

Prerequisites
- Node.js 18+

Quick start
1) Install deps
   npm install

2) Start API and Web in dev mode
   npm run dev

3) In a new terminal, initialize an intent file in a sample repo directory
   npx stratopilot init

4) Trigger a deployment (this registers the repo and creates a simulated multi-region rollout)
   npx stratopilot deploy --name my-app --git https://github.com/your/repo.git --regions us-east,eu-west --budget 2000

5) Open the dashboard
   http://localhost:5173

Monorepo scripts
- npm run dev: Runs API on 4000 and Web on 5173 concurrently
- npm run build: Builds all workspaces

Architecture (Prototype)
- Control plane (apps/api):
  - Persists repos and deployments in SQLite (file: data/stratopilot.db)
  - Simulates deployments with staged status updates per region
  - Emits log events over WebSocket
  - Provides REST endpoints to register repos and trigger deployments
- CLI (packages/cli):
  - Creates a stratopilot.yaml (intent file)
  - Calls API to register and deploy repos
- Dashboard (apps/web):
  - Lists repos and deployments; live-updates status via polling/WebSocket

Security note
This is a local prototype. Do not expose it to the internet. No auth is implemented.

CLI note
If npx cannot find the CLI locally, you can run it via workspace:
  npm run build -w packages/cli
  node packages/cli/dist/index.js deploy --name my-app --git https://github.com/your/repo.git --regions us-east,eu-west --budget 2000

License
Apache-2.0

