// The sync engine, shared by the collector's cron and POST /api/sync.
//
// Two guarantees the task leans on:
//  - Every write is an upsert on (propertyKey, date), so re-running a date
//    corrects it rather than duplicating it.
//  - One property's failure never swallows another's data. Each property is
//    attempted, each failure is stored as a syncRuns document carrying GA's
//    own error text and the property label, and the overall result reports
//    whether anything failed so a CLI run can exit non-zero.

import { collections } from "./db.js"
import { config } from "./config.js"
import { fetchPropertyRange } from "./ga/client.js"
import { toDailyDocuments } from "./ga/transform.js"
import { assertDateString, addDays, todayInTimezone } from "./lib/dates.js"
import { listEnabledProperties } from "./seed.js"

// The last full day in the collector's timezone — the collector runs at 09:00
// Asia/Yerevan and wants yesterday there, not yesterday in UTC.
export function lastFullDay(now = new Date()) {
  return addDays(todayInTimezone(config.collectorTimezone, now), -1)
}

export function dailyWindow(now = new Date()) {
  const to = lastFullDay(now)
  return { from: addDays(to, -(config.refetchDays - 1)), to }
}

export function backfillWindow(now = new Date()) {
  const to = lastFullDay(now)
  return { from: addDays(to, -(config.backfillDays - 1)), to }
}

async function storeDocuments(propertyKey, documents) {
  const { dailyMetrics } = collections()
  if (documents.length === 0) return { upserted: 0, modified: 0 }

  const operations = documents.map(doc => ({
    updateOne: {
      filter: { propertyKey, date: doc.date },
      update: { $set: { ...doc, propertyKey } },
      upsert: true,
    },
  }))
  const result = await dailyMetrics.bulkWrite(operations, { ordered: false })
  return {
    upserted: result.upsertedCount ?? 0,
    modified: result.modifiedCount ?? 0,
  }
}

/**
 * Pulls [from, to] for one property and stores the result.
 *
 * Always resolves — a GA failure becomes `{ status: 'failed', error }` and a
 * stored syncRuns document, never a rejected promise, so the caller's loop
 * carries on to the next property.
 */
export async function syncProperty(property, from, to, client) {
  assertDateString(from, "from")
  assertDateString(to, "to")
  const { syncRuns } = collections()
  const startedAt = new Date()
  const run = {
    propertyKey: property.key,
    propertyLabel: property.label,
    ga4PropertyId: property.ga4PropertyId,
    dateRange: { from, to },
    status: "running",
    error: null,
    startedAt,
    finishedAt: null,
  }
  const { insertedId } = await syncRuns.insertOne(run)

  try {
    const responses = await fetchPropertyRange(property, from, to, client)
    const documents = toDailyDocuments(responses, from, to)
    const { upserted, modified } = await storeDocuments(property.key, documents)
    const datesWithData = documents.filter(doc => doc.hasData).length

    const finished = {
      status: "succeeded",
      finishedAt: new Date(),
      datesRequested: documents.length,
      datesWithData,
      // Explicitly recorded rather than inferred: a succeeded run over 90
      // days where every date is no-data is a real, meaningful outcome and
      // should not look like a failure in the UI.
      datesWithoutData: documents.length - datesWithData,
      upserted,
      modified,
    }
    await syncRuns.updateOne({ _id: insertedId }, { $set: finished })
    return { propertyKey: property.key, ...finished }
  } catch (err) {
    const failed = {
      status: "failed",
      // GA's own message, already prefixed with the property label and id by
      // ga/client.js. Stored so the dashboard can show it.
      error: err.message,
      finishedAt: new Date(),
    }
    await syncRuns.updateOne({ _id: insertedId }, { $set: failed })
    return { propertyKey: property.key, ...failed }
  }
}

/**
 * Syncs every enabled property over the same window.
 *
 * @returns {{ from, to, results, failed }} `failed` is the count of
 *   properties whose pull failed, for a caller that needs an exit code.
 */
export async function syncAll({ from, to, propertyKeys } = {}) {
  const window = from && to ? { from, to } : dailyWindow()
  let properties = await listEnabledProperties()
  if (propertyKeys?.length) {
    properties = properties.filter(p => propertyKeys.includes(p.key))
    const missing = propertyKeys.filter(k => !properties.some(p => p.key === k))
    if (missing.length) {
      const error = new Error(`Unknown or disabled property key(s): ${missing.join(", ")}`)
      // A bad key is the caller's mistake, so the route answers 400 rather
      // than letting the wrapper report it as a server fault.
      error.status = 400
      throw error
    }
  }
  if (properties.length === 0) {
    return { ...window, results: [], failed: 0 }
  }

  const results = []
  for (const property of properties) {
    results.push(await syncProperty(property, window.from, window.to))
  }
  return { ...window, results, failed: results.filter(r => r.status === "failed").length }
}

/**
 * The collector's boot pull: a property with no stored data yet gets the full
 * backfill window, one that already has data gets only the trailing refetch.
 * So the first `docker compose up` backfills 90 days, and a restart a week
 * later does not re-pull all 90.
 */
export async function syncOnBoot() {
  const { dailyMetrics } = collections()
  const properties = await listEnabledProperties()
  const backfill = backfillWindow()
  const daily = dailyWindow()

  const results = []
  for (const property of properties) {
    const stored = await dailyMetrics.countDocuments({ propertyKey: property.key }, { limit: 1 })
    const window = stored === 0 ? backfill : daily
    results.push({
      ...(await syncProperty(property, window.from, window.to)),
      window,
      reason: stored === 0 ? "backfill" : "refetch",
    })
  }
  return { results, failed: results.filter(r => r.status === "failed").length }
}
