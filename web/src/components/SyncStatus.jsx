// Sync status: the last pull and the last *successful* pull per property, plus
// the stored error text when the last one failed.
//
// Acceptance criterion 4 lives here — a bad property id has to be visible with
// GA's own message, not a silently empty section.

function when(timestamp) {
  if (!timestamp) return "never"
  return new Date(timestamp).toLocaleString()
}

export function SyncStatus({ syncRuns }) {
  if (!syncRuns) return <p className="muted">Loading…</p>
  const { byProperty, runs } = syncRuns

  return (
    <div className="card">
      {byProperty.map(entry => {
        const status = entry.lastRun?.status ?? null
        const failed = status === "failed"
        // All three states, not just failed-or-not. A run left at `running` by
        // a restart mid-pull stays the newest run forever, and the first boot
        // — a 90-day backfill — is exactly when that happens. Calling it a
        // success would assert a pull landed that never finished.
        const running = status === "running"
        const label = !entry.lastRun
          ? "— never pulled"
          : failed
            ? "✕ last pull failed"
            : running
              ? "⟳ last pull still running (or interrupted)"
              : "✓ last pull succeeded"
        return (
          <div key={entry.propertyKey} style={{ paddingBottom: 6 }}>
            <div className="sync-row">
              <strong>{entry.label}</strong>
              {/* Glyph plus word, so state never rests on colour. */}
              <span className={failed ? "status-bad" : running ? "muted" : "status-good"}>{label}</span>
              <span className="muted" style={{ marginLeft: "auto", fontSize: 12 }}>
                last success {when(entry.lastSuccess?.finishedAt)}
                {entry.lastSuccess &&
                  ` · ${entry.lastSuccess.datesWithData}/${entry.lastSuccess.datesRequested} dates with data`}
              </span>
            </div>
            {failed && <div className="error-text">{entry.lastRun.error}</div>}
          </div>
        )
      })}

      <table style={{ marginTop: 14 }}>
        <thead>
          <tr>
            <th>Started</th>
            <th>Property</th>
            <th>Range</th>
            <th>Status</th>
            <th className="num">With data</th>
          </tr>
        </thead>
        <tbody>
          {runs.slice(0, 15).map(run => (
            <tr key={`${run.propertyKey}-${run.startedAt}`}>
              <td>{when(run.startedAt)}</td>
              <td>{run.propertyLabel ?? run.propertyKey}</td>
              <td className="muted">
                {run.dateRange?.from} → {run.dateRange?.to}
              </td>
              <td className={run.status === "failed" ? "status-bad" : undefined}>
                {run.status === "failed" ? "✕ failed" : run.status === "running" ? "running" : "✓ succeeded"}
              </td>
              <td className="num">
                {run.status === "succeeded" ? `${run.datesWithData}/${run.datesRequested}` : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
