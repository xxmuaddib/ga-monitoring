// The three baselines and the ±25% movement threshold the daily routine
// established (tools/analytics-report/report.js in sky-am-website: baselines
// at report.js:162, MOVEMENT_THRESHOLD at report.js:55). Pure functions, no
// Mongo and no GA client, so the whole comparison layer is unit-testable.
//
// The rule that matters most here: a day with `hasData: false` is a day GA4
// returned no rows for. It is NOT a zero. A zero would make every delta read
// as -100%, which is exactly the misreading the routine was built to avoid.
// Every function below treats such a day as absent — it contributes nothing
// to an average and produces a `null` delta rather than a number.

export const MOVEMENT_THRESHOLD = 0.25
export const TRAILING_WINDOW_DAYS = 28
export const METRICS = ["sessions", "totalUsers", "newUsers"]

import { addDays } from "./dates.js"

export function baselineDates(date) {
  return {
    priorDay: addDays(date, -1),
    sameWeekdayPriorWeek: addDays(date, -7),
    trailing28: {
      start: addDays(date, -TRAILING_WINDOW_DAYS),
      end: addDays(date, -1),
    },
  }
}

// A stored document counts as data only when the collector actually saw rows
// for it. Anything missing, or explicitly flagged hasData:false, is absent.
export function hasData(doc) {
  return Boolean(doc) && doc.hasData === true
}

export function pctChange(current, baseline) {
  if (baseline === null || baseline === undefined) return null
  if (baseline === 0) return current === 0 ? 0 : null
  return (current - baseline) / baseline
}

export function isFlagged(pct) {
  return pct !== null && pct !== undefined && Math.abs(pct) >= MOVEMENT_THRESHOLD
}

// Daily average over the window, computed only across days that have data.
// 14 days of data in a 28-day window averages over those 14 — dividing by a
// fixed 28 would silently halve the baseline and invent a drop. Returns null
// when the window holds no data at all, which propagates to a null delta.
export function trailingAverage(docs) {
  const present = docs.filter(hasData)
  if (present.length === 0) return null
  const avg = {}
  for (const metric of METRICS) {
    const total = present.reduce((sum, doc) => sum + (doc[metric] ?? 0), 0)
    avg[metric] = total / present.length
  }
  avg.daysWithData = present.length
  avg.daysInWindow = docs.length
  return avg
}

// `pct: null` has two causes that mean opposite things, so the comparison says
// which one it is. `baselinePresent: false` is "that day has no data" — the
// no-data rule. `baselinePresent: true` with `pct: null` is a baseline that
// was a real, measured zero: a division that cannot be done, not a day that
// was never measured. Without the flag the UI reads a recovery from 0 to 50
// sessions as "no data" and never flags it — the same misreading this app
// exists to prevent, pointed the other way.
function comparison(current, baselineValue) {
  const pct = pctChange(current, baselineValue)
  return {
    baseline: baselineValue,
    baselinePresent: baselineValue !== null && baselineValue !== undefined,
    pct,
    flagged: isFlagged(pct),
  }
}

// One metric's current value plus its delta against each of the three
// baselines. `baselines[name] === null` means that baseline has no data, and
// the comparison carries `pct: null` so the UI can say so instead of drawing
// a number.
export function compareMetric(current, baselines) {
  return {
    value: current,
    priorDay: comparison(current, baselines.priorDay),
    sameWeekdayPriorWeek: comparison(current, baselines.sameWeekdayPriorWeek),
    trailing28: comparison(current, baselines.trailing28),
  }
}

/**
 * Builds the overview row for one property on one date.
 *
 * Every argument is a stored dailyMetrics document or null/undefined. If the
 * target day itself has no data the row is `hasData: false` with no metrics
 * at all — acceptance criterion 5: it renders as "no data" and no delta is
 * computed from it.
 */
export function buildOverviewRow({ property, date, today, priorDay, sameWeekdayPriorWeek, trailingDocs }) {
  const base = {
    propertyKey: property.key,
    label: property.label,
    siteUrl: property.siteUrl,
    consentGated: Boolean(property.consentGated),
    date,
  }

  if (!hasData(today)) {
    return { ...base, hasData: false, metrics: null }
  }

  const trailing = trailingAverage(trailingDocs ?? [])
  const metrics = {}
  for (const metric of METRICS) {
    metrics[metric] = compareMetric(today[metric] ?? 0, {
      priorDay: hasData(priorDay) ? priorDay[metric] ?? 0 : null,
      sameWeekdayPriorWeek: hasData(sameWeekdayPriorWeek)
        ? sameWeekdayPriorWeek[metric] ?? 0
        : null,
      trailing28: trailing ? trailing[metric] : null,
    })
  }

  return {
    ...base,
    hasData: true,
    metrics,
    baselineCoverage: {
      priorDay: hasData(priorDay),
      sameWeekdayPriorWeek: hasData(sameWeekdayPriorWeek),
      trailing28DaysWithData: trailing ? trailing.daysWithData : 0,
    },
    fetchedAt: today.fetchedAt ?? null,
  }
}
