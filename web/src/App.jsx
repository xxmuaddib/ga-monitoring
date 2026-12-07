// One page: overview, project detail, sync status. Project selection is local
// state rather than a route — there is one page and no deep links to support.

import { useCallback, useEffect, useState } from "react"

import { addDays, api } from "./api.js"
import { OverviewCard } from "./components/OverviewCard.jsx"
import { ProjectDetail } from "./components/ProjectDetail.jsx"
import { SyncStatus } from "./components/SyncStatus.jsx"

const DETAIL_DAYS = 90

export function App() {
  const [health, setHealth] = useState(null)
  const [date, setDate] = useState(null)
  const [overview, setOverview] = useState(null)
  const [selected, setSelected] = useState(null)
  const [detail, setDetail] = useState(null)
  const [syncRuns, setSyncRuns] = useState(null)
  const [error, setError] = useState(null)
  const [syncing, setSyncing] = useState(false)

  // The default date is the API's idea of the last full day in the collector's
  // timezone, not the browser's — the two disagree for several hours a day.
  useEffect(() => {
    api
      .health()
      .then(result => {
        setHealth(result)
        setDate(current => current ?? result.lastFullDay)
      })
      .catch(err => setError(err.message))
  }, [])

  const loadOverview = useCallback(async chosen => {
    const result = await api.overview(chosen)
    setOverview(result)
    setSelected(current => current ?? result.rows[0]?.propertyKey ?? null)
  }, [])

  const loadSyncRuns = useCallback(() => api.syncRuns().then(setSyncRuns), [])

  useEffect(() => {
    if (!date) return
    setError(null)
    loadOverview(date).catch(err => setError(err.message))
    loadSyncRuns().catch(err => setError(err.message))
  }, [date, loadOverview, loadSyncRuns])

  useEffect(() => {
    if (!selected || !date) return
    setDetail(null)
    api
      .metrics(selected, addDays(date, -(DETAIL_DAYS - 1)), date)
      .then(setDetail)
      .catch(err => setError(err.message))
  }, [selected, date])

  async function runSync() {
    setSyncing(true)
    setError(null)
    try {
      const result = await api.sync({ from: addDays(date, -2), to: date })
      const failed = result.results.filter(r => r.status === "failed")
      if (failed.length) {
        setError(
          `Sync finished with ${failed.length} failed property(ies) — see Sync status below for GA's message.`,
        )
      }
      await Promise.all([loadOverview(date), loadSyncRuns()])
      if (selected) setDetail(await api.metrics(selected, addDays(date, -(DETAIL_DAYS - 1)), date))
    } catch (err) {
      setError(err.message)
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="app">
      <header className="masthead">
        <div>
          <h1>GA Monitoring</h1>
          <p>
            Daily GA4 metrics per project. Movement past ±
            {((overview?.movementThreshold ?? 0.25) * 100).toFixed(0)}% against any baseline is
            flagged.
          </p>
        </div>
        {/* Filters in one row above the charts. */}
        <div className="filters">
          <label className="field">
            Date
            <input
              type="date"
              value={date ?? ""}
              max={health?.lastFullDay}
              onChange={event => event.target.value && setDate(event.target.value)}
            />
          </label>
          <label className="field">
            Project
            <select value={selected ?? ""} onChange={event => setSelected(event.target.value)}>
              {(overview?.rows ?? []).map(row => (
                <option key={row.propertyKey} value={row.propertyKey}>
                  {row.label}
                </option>
              ))}
            </select>
          </label>
          <button className="primary" type="button" onClick={runSync} disabled={syncing || !date}>
            {syncing ? "Syncing…" : "Sync last 3 days"}
          </button>
        </div>
      </header>

      {error && (
        <div className="banner">
          <strong className="status-bad">✕ </strong>
          {error}
        </div>
      )}

      <section className="panel">
        <h2>Overview · {date ?? "…"}</h2>
        {!overview ? (
          <p className="muted">Loading…</p>
        ) : overview.rows.length === 0 ? (
          <div className="card">
            <p className="nodata">No enabled properties. Add a row to the properties collection.</p>
          </div>
        ) : (
          <div className="card-grid">
            {overview.rows.map(row => (
              <OverviewCard key={row.propertyKey} row={row} onSelect={setSelected} />
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Project detail · last {DETAIL_DAYS} days</h2>
        <ProjectDetail detail={detail} date={date} />
      </section>

      <section className="panel">
        <h2>Sync status</h2>
        <SyncStatus syncRuns={syncRuns} />
      </section>
    </div>
  )
}
