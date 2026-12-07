// Dates are plain 'YYYY-MM-DD' strings everywhere in this app — in Mongo, in
// the API, in the UI, and in the GA4 request. That is the same shape GA4's
// `date` dimension returns, so there is no point in the stack where a date
// becomes a Date object and picks up a timezone.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function isDateString(value) {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false
  // A month or day out of range (2026-13-01) parses to NaN, which would make
  // toISOString throw rather than return a mismatch.
  const ms = Date.parse(`${value}T00:00:00Z`)
  if (Number.isNaN(ms)) return false
  // Reject 2026-02-30 and friends: round-tripping through UTC only gives back
  // the same string for a date that actually exists.
  return new Date(ms).toISOString().slice(0, 10) === value
}

export function assertDateString(value, label = "date") {
  if (!isDateString(value)) {
    throw new Error(`${label} must be a YYYY-MM-DD date, got ${JSON.stringify(value)}`)
  }
  return value
}

export function addDays(date, delta) {
  assertDateString(date)
  const ms = Date.parse(`${date}T00:00:00Z`) + delta * 86400000
  return new Date(ms).toISOString().slice(0, 10)
}

// Inclusive on both ends. Returns [] if `to` is before `from` rather than
// looping forever.
export function dateRange(from, to) {
  assertDateString(from, "from")
  assertDateString(to, "to")
  const out = []
  let cursor = from
  while (cursor <= to) {
    out.push(cursor)
    cursor = addDays(cursor, 1)
  }
  return out
}

// GA4's `date` dimension comes back as 'YYYYMMDD' with no separators.
export function fromGaDate(raw) {
  if (typeof raw !== "string" || !/^\d{8}$/.test(raw)) {
    throw new Error(`Unexpected GA4 date dimension value ${JSON.stringify(raw)}`)
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`
}

// "Today" in a named timezone, as a date string. Used to pick the last full
// day to pull: the collector runs at 09:00 Asia/Yerevan and wants yesterday
// in Yerevan, not yesterday in whatever the container's clock is set to.
export function todayInTimezone(timeZone, now = new Date()) {
  // en-CA gives YYYY-MM-DD directly.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now)
}
