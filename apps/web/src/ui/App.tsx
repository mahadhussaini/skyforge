import React, { useEffect, useMemo, useState } from 'react'

type Repo = { id: string; name: string; git_url: string; created_at: string }
type Deployment = { id: string; repo_id: string; name: string; regions: string; budget: number; status: string; created_at: string; updated_at: string }
type Event = { id?: string; deployment_id?: string; ts: string; level: string; message: string }

const API_BASE = 'http://localhost:4000'

export function App() {
  const [repos, setRepos] = useState<Repo[]>([])
  const [deployments, setDeployments] = useState<Deployment[]>([])
  const [selectedDeployment, setSelectedDeployment] = useState<string | null>(null)
  const [events, setEvents] = useState<Event[]>([])
  const [form, setForm] = useState({ name: '', git: '', regions: 'us-east,eu-west', budget: 1000 })
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    fetch(`${API_BASE}/repos`).then(r => r.json()).then(setRepos)
    fetch(`${API_BASE}/deployments`).then(r => r.json()).then(setDeployments)
    const int = setInterval(() => {
      fetch(`${API_BASE}/deployments`).then(r => r.json()).then(setDeployments)
    }, 2000)
    return () => clearInterval(int)
  }, [])

  useEffect(() => {
    if (!selectedDeployment) return
    fetch(`${API_BASE}/deployments/${selectedDeployment}/events`).then(r => r.json()).then(setEvents)
    const ws = new WebSocket('ws://localhost:4000/ws')
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'subscribe-deployment', deploymentId: selectedDeployment }))
    })
    ws.addEventListener('message', (ev) => {
      try {
        const data = JSON.parse(ev.data)
        if (data.type === 'event' && data.deploymentId === selectedDeployment) {
          setEvents(prev => [...prev, { ts: data.ts, level: data.level, message: data.message }])
        }
      } catch {}
    })
    return () => ws.close()
  }, [selectedDeployment])

  const repoById = useMemo(() => Object.fromEntries(repos.map(r => [r.id, r])), [repos])

  async function triggerDeploy(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name || !form.git) return
    setSubmitting(true)
    try {
      const res = await fetch(`${API_BASE}/deploy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: form.name, git: form.git, regions: form.regions, budget: Number(form.budget) })
      })
      const json = await res.json()
      if (!res.ok) throw new Error(JSON.stringify(json))
      // Refresh lists
      const [reposResp, depsResp] = await Promise.all([
        fetch(`${API_BASE}/repos`).then(r => r.json()),
        fetch(`${API_BASE}/deployments`).then(r => r.json())
      ])
      setRepos(reposResp)
      setDeployments(depsResp)
      // Auto select new deployment
      const first = depsResp[0]
      if (first) setSelectedDeployment(first.id)
    } catch (err) {
      console.error(err)
      alert('Failed to trigger deployment')
    } finally {
      setSubmitting(false)
    }
  }

  async function triggerRollback(id: string) {
    try {
      const res = await fetch(`${API_BASE}/deployments/${id}/rollback`, { method: 'POST' })
      const json = await res.json();
      if (!res.ok) throw new Error(JSON.stringify(json))
      const depsResp = await fetch(`${API_BASE}/deployments`).then(r => r.json())
      setDeployments(depsResp)
      setSelectedDeployment(id)
    } catch (err) {
      console.error(err)
      alert('Failed to rollback')
    }
  }

  return (
    <div className="grid [grid-template-columns:300px_1fr] h-screen">
      <aside className="border-r border-slate-800 p-4 overflow-auto">
        <h2 className="text-xl font-semibold">StratoPilot</h2>
        <h3 className="mt-4 mb-2 text-sm uppercase tracking-wide text-slate-400">Repositories</h3>
        <ul className="space-y-2">
          {repos.map(r => (
            <li key={r.id} className="opacity-90">
              <div className="font-semibold">{r.name}</div>
              <div className="text-xs text-slate-400 break-all">{r.git_url}</div>
            </li>
          ))}
        </ul>
      </aside>
      <main className="p-4 overflow-auto space-y-4">
        <section className="bg-slate-900/60 border border-slate-800 rounded-lg p-4">
          <h3 className="text-lg font-medium">New Deployment</h3>
          <form onSubmit={triggerDeploy} className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
            <label className="grid gap-1">
              <span className="text-xs text-slate-400">Name</span>
              <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="my-app" className="bg-slate-900 text-slate-100 border border-slate-700 rounded-md px-3 py-2 outline-none focus:ring-1 focus:ring-sky-500" />
            </label>
            <label className="grid gap-1">
              <span className="text-xs text-slate-400">Git URL</span>
              <input value={form.git} onChange={e => setForm({ ...form, git: e.target.value })} placeholder="https://github.com/you/repo.git" className="bg-slate-900 text-slate-100 border border-slate-700 rounded-md px-3 py-2 outline-none focus:ring-1 focus:ring-sky-500" />
            </label>
            <label className="grid gap-1">
              <span className="text-xs text-slate-400">Regions (comma-separated)</span>
              <input value={form.regions} onChange={e => setForm({ ...form, regions: e.target.value })} className="bg-slate-900 text-slate-100 border border-slate-700 rounded-md px-3 py-2 outline-none focus:ring-1 focus:ring-sky-500" />
            </label>
            <label className="grid gap-1">
              <span className="text-xs text-slate-400">Budget (USD)</span>
              <input type="number" value={form.budget} onChange={e => setForm({ ...form, budget: Number(e.target.value) })} className="bg-slate-900 text-slate-100 border border-slate-700 rounded-md px-3 py-2 outline-none focus:ring-1 focus:ring-sky-500" />
            </label>
            <div>
              <button disabled={submitting || !form.name || !form.git} type="submit" className={`mt-6 px-4 py-2 rounded-md border text-sm ${submitting ? 'bg-slate-800 border-slate-700 text-slate-300 cursor-not-allowed' : 'bg-sky-700 hover:bg-sky-600 border-sky-600 text-white'}`}>
                {submitting ? 'Deploying…' : 'Deploy'}
              </button>
            </div>
          </form>
        </section>

        <div className="flex items-center justify-between">
          <h3 className="text-lg font-medium">Deployments</h3>
        </div>
        <div className="overflow-auto rounded-lg border border-slate-800">
          <table className="w-full text-sm">
            <thead className="bg-slate-900/50">
              <tr className="text-left border-b border-slate-800">
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Repo</th>
                <th className="px-3 py-2">Regions</th>
                <th className="px-3 py-2">Budget</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {deployments.map(d => (
                <tr key={d.id} className="border-b border-slate-800">
                  <td className="px-3 py-2 font-medium">{d.name}</td>
                  <td className="px-3 py-2">{repoById[d.repo_id]?.name ?? d.repo_id}</td>
                  <td className="px-3 py-2">{d.regions}</td>
                  <td className="px-3 py-2">${d.budget}</td>
                  <td className="px-3 py-2">
                    <StatusPill status={d.status} />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex gap-2">
                      <button onClick={() => setSelectedDeployment(d.id)} className="px-3 py-1.5 rounded-md border bg-slate-800 hover:bg-slate-700 border-slate-700">View</button>
                      <button onClick={() => triggerRollback(d.id)} className="px-3 py-1.5 rounded-md border bg-rose-900/80 hover:bg-rose-800 border-rose-900 text-rose-100">Rollback</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {selectedDeployment && (
          <section className="space-y-2">
            <h3 className="text-lg font-medium">Live Events (Deployment #{selectedDeployment})</h3>
            <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-3 max-h-64 overflow-auto thin-scrollbar font-mono text-xs">
              {events.map((e, i) => (
                <div key={i} className={`${e.level === 'success' ? 'text-emerald-300' : e.level === 'error' ? 'text-rose-300' : 'text-slate-200'} mb-1`}>
                  <span className="text-slate-400">{new Date(e.ts).toLocaleTimeString()}</span> [{e.level}] {e.message}
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  )
}

function StatusPill({ status }: { status: string }) {
  const cls = status === 'healthy'
    ? 'bg-emerald-900/50 text-emerald-300'
    : status === 'pending'
    ? 'bg-amber-900/40 text-amber-300'
    : status === 'rolling_back'
    ? 'bg-slate-800 text-slate-300'
    : status === 'rolled_back'
    ? 'bg-rose-950 text-rose-300'
    : 'bg-slate-800 text-slate-300'
  return <span className={`px-2 py-0.5 rounded-md text-xs ${cls}`}>{status}</span>
}

