// Turns GA4 runReport responses into one dailyMetrics document per date.
//
// Pure: no client, no credentials, no Mongo. This is where the no-zero rule
// is actually implemented, and keeping it pure is what makes that rule
// testable — the reference script only stated the rule in a comment
// (report.js:31) while its code turned an empty response into a real zero
// (report.js:246).
//
// Every query sends the `date` dimension over the whole range, so GA4 returns
// one row per date *that has data*. A date missing from the response is
// therefore no-data by construction rather than by inference, and the
// 90-day backfill costs four requests per property instead of ~360.

import { dateRange, fromGaDate } from "../lib/dates.js"

function num(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function rows(response) {
  return response?.rows ?? []
}

// Groups rows of [date, key] -> metric into { 'YYYY-MM-DD': [{...}] },
// already sorted by metric descending and capped at `limit` per date.
function groupByDate(response, keyName, valueName, limit) {
  const byDate = new Map()
  for (const row of rows(response)) {
    const date = fromGaDate(row.dimensionValues?.[0]?.value)
    const key = row.dimensionValues?.[1]?.value ?? "(not set)"
    const value = num(row.metricValues?.[0]?.value)
    if (!byDate.has(date)) byDate.set(date, [])
    byDate.get(date).push({ [keyName]: key, [valueName]: value })
  }
  for (const [date, list] of byDate) {
    list.sort((a, b) => b[valueName] - a[valueName])
    byDate.set(date, limit ? list.slice(0, limit) : list)
  }
  return byDate
}

export const TOP_LIMIT = 10

/**
 * @param {object} responses  the four runReport responses for one property
 * @param {string} from       inclusive start date, 'YYYY-MM-DD'
 * @param {string} to         inclusive end date
 * @returns {object[]}        one document per date in [from, to], in order
 */
export function toDailyDocuments({ core, landingPages, sources, events }, from, to, fetchedAt = new Date()) {
  const coreByDate = new Map()
  for (const row of rows(core)) {
    const date = fromGaDate(row.dimensionValues?.[0]?.value)
    const values = row.metricValues ?? []
    coreByDate.set(date, {
      sessions: num(values[0]?.value),
      totalUsers: num(values[1]?.value),
      newUsers: num(values[2]?.value),
    })
  }

  const landingByDate = groupByDate(landingPages, "path", "sessions", TOP_LIMIT)
  const sourcesByDate = groupByDate(sources, "sourceMedium", "sessions", TOP_LIMIT)
  const eventsByDate = groupByDate(events, "eventName", "eventCount", TOP_LIMIT)

  return dateRange(from, to).map(date => {
    const coreForDate = coreByDate.get(date)

    // No core row for this date means GA4 succeeded and had nothing to
    // report. Store the marker, not zeroes.
    if (!coreForDate) {
      return {
        date,
        hasData: false,
        sessions: null,
        totalUsers: null,
        newUsers: null,
        landingPages: [],
        sources: [],
        events: [],
        fetchedAt,
      }
    }

    return {
      date,
      hasData: true,
      ...coreForDate,
      landingPages: landingByDate.get(date) ?? [],
      sources: sourcesByDate.get(date) ?? [],
      events: eventsByDate.get(date) ?? [],
      fetchedAt,
    }
  })
}
