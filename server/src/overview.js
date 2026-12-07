// GET /api/overview's data access. The comparison arithmetic itself lives in
// lib/baselines.js, which has no Mongo in it; this file only fetches the
// documents that function needs.

import { collections } from "./db.js"
import { baselineDates, buildOverviewRow } from "./lib/baselines.js"
import { dateRange } from "./lib/dates.js"
import { listEnabledProperties } from "./seed.js"

// "GA4 returned no rows" and "the pull failed" both leave a property with no
// stored document, and they mean opposite things. The overview carries the
// last run's outcome so a card can say which one it is — a failed property
// must never be dressed up as a quiet no-data day.
async function lastRunByProperty(propertyKeys) {
  const { syncRuns } = collections()
  const entries = await Promise.all(
    propertyKeys.map(async key => {
      const [run] = await syncRuns
        .find({ propertyKey: key }, { projection: { _id: 0, status: 1, error: 1, finishedAt: 1 } })
        .sort({ startedAt: -1 })
        .limit(1)
        .toArray()
      return [key, run ?? null]
    }),
  )
  return new Map(entries)
}

export async function overviewForDate(date) {
  const { dailyMetrics } = collections()
  const properties = await listEnabledProperties()
  if (properties.length === 0) return []

  const dates = baselineDates(date)
  const window = dateRange(dates.trailing28.start, dates.trailing28.end)
  const wanted = new Set([date, dates.priorDay, dates.sameWeekdayPriorWeek, ...window])

  // One query for every property and every date involved, then indexed in
  // memory — 2 properties × 30 dates is small, and it keeps the per-property
  // loop free of round trips.
  const docs = await dailyMetrics
    .find({
      propertyKey: { $in: properties.map(p => p.key) },
      date: { $in: [...wanted] },
    })
    .toArray()

  const index = new Map()
  for (const doc of docs) index.set(`${doc.propertyKey}|${doc.date}`, doc)
  const get = (key, d) => index.get(`${key}|${d}`) ?? null

  const lastRuns = await lastRunByProperty(properties.map(p => p.key))

  return properties.map(property => ({
    ...buildOverviewRow({
      property,
      date,
      today: get(property.key, date),
      priorDay: get(property.key, dates.priorDay),
      sameWeekdayPriorWeek: get(property.key, dates.sameWeekdayPriorWeek),
      // Missing dates stay in the array as nulls rather than being filtered
      // out: trailingAverage counts only the days with data anyway, and
      // keeping the holes makes its `daysInWindow` the real 28-day window
      // instead of however many documents happened to exist.
      trailingDocs: window.map(d => get(property.key, d)),
    }),
    lastSync: lastRuns.get(property.key),
  }))
}
