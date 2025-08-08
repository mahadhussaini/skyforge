import express from 'express';
import cors from 'cors';
import { WebSocketServer, WebSocket as WSWebSocket } from 'ws';
import { z } from 'zod';
import path from 'path';
import fs from 'fs';
import { nanoid } from 'nanoid';

const app = express();
app.use(cors());
app.use(express.json());

// Ensure data directory and JSON store
const dataDir = path.join(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
const storePath = path.join(dataDir, 'store.json');
type Repo = { id: string; name: string; git_url: string; created_at: string };
type Deployment = { id: string; repo_id: string; name: string; regions: string; budget: number; status: string; created_at: string; updated_at: string };
type DeploymentEvent = { id: string; deployment_id: string; ts: string; level: string; message: string };
type Store = { repos: Repo[]; deployments: Deployment[]; events: DeploymentEvent[] };
const defaultStore: Store = { repos: [], deployments: [], events: [] };
function readStore(): Store {
  if (!fs.existsSync(storePath)) return defaultStore;
  try { return JSON.parse(fs.readFileSync(storePath, 'utf8')) as Store } catch { return defaultStore }
}
function writeStore(store: Store) {
  fs.writeFileSync(storePath, JSON.stringify(store, null, 2));
}

// WebSocket server for live logs/events
const server = app.listen(4000, () => {
  console.log('API listening on http://localhost:4000');
});
const wss = new WebSocketServer({ server, path: '/ws' });

type ClientSub = { type: 'deployment', deploymentId: string };
const clientSubs = new Map<WSWebSocket, ClientSub | null>();

wss.on('connection', (socket) => {
  clientSubs.set(socket, null);
  socket.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'subscribe-deployment' && typeof msg.deploymentId === 'string') {
        clientSubs.set(socket, { type: 'deployment', deploymentId: msg.deploymentId });
        socket.send(JSON.stringify({ type: 'subscribed', deploymentId: msg.deploymentId }));
      }
    } catch {}
  });
  socket.on('close', () => clientSubs.delete(socket));
});

function broadcastDeploymentEvent(deploymentId: string, event: any) {
  for (const [socket, sub] of clientSubs.entries()) {
    if (sub && sub.type === 'deployment' && sub.deploymentId === deploymentId) {
      socket.send(JSON.stringify(event));
    }
  }
}

// API routes
app.get('/health', (_req, res) => res.json({ ok: true }));

app.get('/repos', (_req, res) => {
  const store = readStore();
  res.json([...store.repos].reverse());
});

const registerRepoSchema = z.object({
  name: z.string().min(1),
  git: z.string().url()
});
app.post('/repos', (req, res) => {
  const parsed = registerRepoSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });
  const { name, git } = parsed.data;
  const store = readStore();
  const existing = store.repos.find(r => r.git_url === git);
  if (existing) return res.json(existing);
  const now = new Date().toISOString();
  const repo: Repo = { id: nanoid(), name, git_url: git, created_at: now };
  store.repos.push(repo);
  writeStore(store);
  res.status(201).json(repo);
});

app.get('/deployments', (_req, res) => {
  const store = readStore();
  res.json([...store.deployments].reverse());
});

app.get('/repos/:repoId/deployments', (req, res) => {
  const repoId = req.params.repoId;
  const store = readStore();
  res.json(store.deployments.filter(d => d.repo_id === repoId).reverse());
});

app.get('/deployments/:id/events', (req, res) => {
  const id = req.params.id;
  const store = readStore();
  res.json(store.events.filter(e => e.deployment_id === id));
});

// Rollback endpoint
app.post('/deployments/:id/rollback', (req, res) => {
  const id = req.params.id;
  const store = readStore();
  const d = store.deployments.find(d => d.id === id);
  if (!d) return res.status(404).json({ error: 'not found' });
  // Mark status transitioning
  d.status = 'rolling_back';
  d.updated_at = new Date().toISOString();
  writeStore(store);
  logEvent(id, 'info', 'Rollback initiated');
  queueSimulatedRollback(id);
  res.status(202).json({ id, status: 'rolling_back' });
});

const deploySchema = z.object({
  name: z.string().min(1),
  git: z.string().url(),
  regions: z.string().min(1), // comma-separated
  budget: z.number().int().positive()
});

app.post('/deploy', (req, res) => {
  const parsed = deploySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });
  const { name, git, regions, budget } = parsed.data;
  const store = readStore();
  let repo = store.repos.find(r => r.git_url === git);
  if (!repo) {
    const now = new Date().toISOString();
    repo = { id: nanoid(), name, git_url: git, created_at: now };
    store.repos.push(repo);
  }
  const now = new Date().toISOString();
  const deploymentId = nanoid();
  const deployment: Deployment = { id: deploymentId, repo_id: repo.id, name, regions, budget, status: 'pending', created_at: now, updated_at: now };
  store.deployments.push(deployment);
  writeStore(store);
  queueSimulatedDeployment(deploymentId, name, regions.split(',').map(r => r.trim()));
  res.status(202).json({ id: deploymentId, status: 'pending' });
});

// Simulation engine
function queueSimulatedDeployment(deploymentId: string, name: string, regions: string[]) {
  const steps = [
    { delay: 1000, level: 'info', message: `Build started for ${name}` },
    { delay: 2000, level: 'info', message: 'Build cache hit. Compiling…' },
    { delay: 3500, level: 'info', message: 'Image pushed. Starting canary rollout.' },
  ];
  let elapsed = 0;
  for (const step of steps) {
    elapsed += step.delay;
    setTimeout(() => logEvent(deploymentId, step.level, step.message), elapsed);
  }

  // Per-region rollout
  regions.forEach((region, idx) => {
    const base = 5000 + idx * 1200;
    setTimeout(() => logEvent(deploymentId, 'info', `Canary in ${region}: 20% traffic`), base);
    setTimeout(() => logEvent(deploymentId, 'info', `Health OK in ${region}, ramping to 100%`), base + 1500);
  });

  // Finalize
  setTimeout(() => {
    const store = readStore();
    const d = store.deployments.find(d => d.id === deploymentId);
    if (d) { d.status = 'healthy'; d.updated_at = new Date().toISOString(); }
    writeStore(store);
    logEvent(deploymentId, 'success', 'Deployment healthy in all regions');
  }, 9000 + regions.length * 1200);
}

function logEvent(deploymentId: string, level: string, message: string) {
  const ts = new Date().toISOString();
  const store = readStore();
  store.events.push({ id: nanoid(), deployment_id: deploymentId, ts, level, message });
  writeStore(store);
  broadcastDeploymentEvent(deploymentId, { type: 'event', deploymentId, ts, level, message });
}

function queueSimulatedRollback(deploymentId: string) {
  setTimeout(() => logEvent(deploymentId, 'info', 'Shifting traffic to previous stable version…'), 800);
  setTimeout(() => logEvent(deploymentId, 'info', 'Draining connections from canary…'), 1700);
  setTimeout(() => {
    const store = readStore();
    const d = store.deployments.find(d => d.id === deploymentId);
    if (d) {
      d.status = 'rolled_back';
      d.updated_at = new Date().toISOString();
    }
    writeStore(store);
    logEvent(deploymentId, 'success', 'Rollback complete');
  }, 2800);
}

