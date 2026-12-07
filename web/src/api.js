// Same-origin fetches: nginx proxies /api to the api service, so there is no
// base URL to configure and no CORS.

async function request(path, options) {
  const response = await fetch(path, options)
  const body = await response.json().catch(() => null)
  // 207 is a partial sync — some properties failed. That is a real body worth
  // rendering, not an error, so only 4xx/5xx throw.
  if (response.status >= 400) {
    throw new Error(body?.error ?? `${options?.method ?? "GET"} ${path} returned ${response.status}`)
  }
  return body
}

export const api = {
  health: () => request("/api/health"),
  properties: () => request("/api/properties"),
  overview: date => request(`/api/overview?date=${encodeURIComponent(date)}`),
  metrics: (key, from, to) =>
    request(
      `/api/properties/${encodeURIComponent(key)}/metrics?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ),
  syncRuns: () => request("/api/sync-runs"),
  sync: body =>
    request("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    }),
}

export const METRIC_LABELS = {
  sessions: "Sessions",
  totalUsers: "Total users",
  newUsers: "New users",
}

export const METRIC_KEYS = Object.keys(METRIC_LABELS)

export const BASELINE_LABELS = {
  priorDay: "vs prior day",
  sameWeekdayPriorWeek: "vs same weekday, −1wk",
  trailing28: "vs 28-day avg",
}

export function addDays(date, delta) {
  const ms = Date.parse(`${date}T00:00:00Z`) + delta * 86400000
  return new Date(ms).toISOString().slice(0, 10)
}

export function formatNumber(value) {
  if (value === null || value === undefined) return "—"
  return Number.isInteger(value) ? value.toLocaleString() : value.toFixed(1)
}

// A null pct means the delta could not be computed, and the two reasons read
// differently: a baseline day with no data is "no data", while a baseline that
// was a measured zero is "from 0" — there is no percentage from zero, but the
// day was measured and saying "no data" about it would be false. Either way it
// is never rendered as 0% or as a drop.
export function formatPct(comparison) {
  const { pct, baselinePresent } = comparison ?? {}
  if (pct === null || pct === undefined) {
    return baselinePresent ? "from 0" : "no data"
  }
  const sign = pct >= 0 ? "+" : "−"
  return `${sign}${(Math.abs(pct) * 100).toFixed(1)}%`
}
