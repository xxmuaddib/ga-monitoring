// One card per project for the chosen date: the three metrics, each with its
// delta against the three baselines, anything past ±25% flagged.

import { BASELINE_LABELS, METRIC_KEYS, METRIC_LABELS, formatNumber, formatPct } from "../api.js"

const SERIES_VAR = {
  sessions: "var(--series-sessions)",
  totalUsers: "var(--series-totalUsers)",
  newUsers: "var(--series-newUsers)",
}

const BASELINE_KEYS = ["priorDay", "sameWeekdayPriorWeek", "trailing28"]

function Delta({ label, comparison }) {
  const { pct, flagged, baselinePresent } = comparison
  // A null pct is never 0% and never a drop. It is "no data" when the baseline
  // day has none, and "from 0" when the baseline was a measured zero — those
  // are different facts and the card has to say which.
  const direction = pct === null || pct === undefined ? "" : pct >= 0 ? "up" : "down"
  const title =
    pct === null || pct === undefined
      ? baselinePresent
        ? "The baseline day measured 0, so there is no percentage to compute from it."
        : "GA4 returned no rows for the baseline day, so no delta is computed."
      : undefined
  return (
    <div className="delta">
      <span className="delta-label">{label}</span>
      <span className={`delta-value ${flagged ? direction : ""}`} title={title}>
        {formatPct(comparison)}
        {/* Glyph plus word: the flag never rests on colour. */}
        {flagged && <span className="flag">{pct >= 0 ? "▲ moved" : "▼ moved"}</span>}
      </span>
    </div>
  )
}

export function OverviewCard({ row, onSelect }) {
  const failed = row.lastSync?.status === "failed"
  // A pull that never finished is its own state: not a failure, but not a
  // success either, so the card must not present stored figures as the result
  // of a completed pull.
  const running = row.lastSync?.status === "running"
  return (
    <article className="card">
      <div className="card-head">
        <h3>{row.label}</h3>
        {row.consentGated && (
          <span
            className="tag"
            title="GTM only loads after the cookie banner is accepted (SKY-796), so these sessions undercount real traffic by design."
          >
            consent-gated
          </span>
        )}
      </div>

      {/* A failed pull is shown on top of whatever is stored, not instead of
          it: stale figures from an earlier successful pull are still worth
          seeing, as long as the card says the latest pull did not land. */}
      {failed && (
        <div style={{ marginBottom: 10 }}>
          <p className="status-bad" style={{ margin: "0 0 6px" }}>
            ✕ The last pull for this property failed
            {row.hasData ? " — the figures below may be stale." : " — these figures are missing, not zero."}
          </p>
          <div className="error-text">{row.lastSync.error}</div>
        </div>
      )}

      {running && (
        <p className="muted" style={{ margin: "0 0 10px" }}>
          ⟳ The last pull for this property has not finished
          {row.hasData ? " — the figures below may be incomplete." : "."}
        </p>
      )}

      {!row.hasData ? (
        !failed && !running && (
          <p className="nodata">
            No data for {row.date}. GA4 returned no rows for this property on this date, so no
            deltas are computed.
          </p>
        )
      ) : (
        <>
          {METRIC_KEYS.map(metric => (
            <div className="metric" key={metric}>
              <div className="metric-top">
                <span className="swatch" style={{ background: SERIES_VAR[metric] }} />
                <span className="metric-name">{METRIC_LABELS[metric]}</span>
                <span className="metric-value">{formatNumber(row.metrics[metric].value)}</span>
              </div>
              <div className="deltas">
                {BASELINE_KEYS.map(baseline => (
                  <Delta
                    key={baseline}
                    label={BASELINE_LABELS[baseline]}
                    comparison={row.metrics[metric][baseline]}
                  />
                ))}
              </div>
            </div>
          ))}
          <p className="muted" style={{ fontSize: 11, marginBottom: 0 }}>
            28-day average over {row.baselineCoverage.trailing28DaysWithData} day(s) with data
            {!row.baselineCoverage.priorDay && " · prior day has no data"}
            {!row.baselineCoverage.sameWeekdayPriorWeek && " · same weekday −1wk has no data"}
          </p>
        </>
      )}

      <button className="toggle-table" onClick={() => onSelect(row.propertyKey)} type="button">
        Open {row.label} detail
      </button>
    </article>
  )
}
