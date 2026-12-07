// The Express app. Read-only apart from POST /api/sync.
//
// No auth: this binds to localhost by way of the compose port mapping and is
// not hosted. If it is ever hosted, auth comes first — see CLAUDE.md.

import express from "express"

import { collections } from "./db.js"
import { config } from "./config.js"
import { dateRange, isDateString } from "./lib/dates.js"
import { MOVEMENT_THRESHOLD } from "./lib/baselines.js"
import { overviewForDate } from "./overview.js"
import { lastFullDay, syncAll } from "./sync.js"
import { listEnabledProperties } from "./seed.js"

// A generous ceiling on a manual sync range: well past the 90-day backfill,
// far short of an accidental decade.
const MAX_SYNC_DAYS = 400

function badRequest(res, message) {
  return res.status(400).json({ error: message })
}

// Every route body is wrapped so a thrown error becomes a JSON response with
// its message rather than an unhandled rejection that kills the process. An
// error carrying `status` is a caller mistake and keeps that code; anything
// else is a 500 and gets logged.
function route(handler) {
  return (req, res) => {
    Promise.resolve(handler(req, res)).catch(err => {
      const status = err.status ?? 500
      if (status >= 500) console.error(`[api] ${req.method} ${req.originalUrl} failed:`, err)
      if (!res.headersSent) res.status(status).json({ error: err.message })
    })
  }
}

export function createApp() {
  const app = express()
  app.use(express.json())

  app.get(
    "/api/health",
    route(async (_req, res) => {
      const { dailyMetrics } = collections()
      // Touching Mongo is the point of a health check here — the API is
      // useless without it, so "up" has to mean "up and can read".
      const metricsCount = await dailyMetrics.estimatedDocumentCount()
      res.json({
        status: "ok",
        mongo: "connected",
        dailyMetrics: metricsCount,
        movementThreshold: MOVEMENT_THRESHOLD,
        lastFullDay: lastFullDay(),
        timezone: config.collectorTimezone,
      })
    }),
  )

  app.get(
    "/api/properties",
    route(async (_req, res) => {
      const properties = await listEnabledProperties()
      res.json(properties.map(({ _id, ...rest }) => rest))
    }),
  )

  app.get(
    "/api/properties/:key/metrics",
    route(async (req, res) => {
      const { key } = req.params
      const to = req.query.to ?? lastFullDay()
      const from = req.query.from ?? null
      if (!isDateString(to)) return badRequest(res, "`to` must be a YYYY-MM-DD date")
      if (from !== null && !isDateString(from)) {
        return badRequest(res, "`from` must be a YYYY-MM-DD date")
      }
      if (from && from > to) return badRequest(res, "`from` must not be after `to`")

      const { properties, dailyMetrics } = collections()
      const property = await properties.findOne({ key })
      if (!property) return res.status(404).json({ error: `Unknown property ${key}` })

      const filter = { propertyKey: key, date: { $lte: to } }
      if (from) filter.date.$gte = from
      const series = await dailyMetrics
        .find(filter, { projection: { _id: 0 } })
        .sort({ date: 1 })
        .toArray()

      const { _id, ...propertyFields } = property
      res.json({ property: propertyFields, from, to, series })
    }),
  )

  app.get(
    "/api/overview",
    route(async (req, res) => {
      const date = req.query.date ?? lastFullDay()
      if (!isDateString(date)) return badRequest(res, "`date` must be a YYYY-MM-DD date")
      res.json({
        date,
        movementThreshold: MOVEMENT_THRESHOLD,
        rows: await overviewForDate(date),
      })
    }),
  )

  app.get(
    "/api/sync-runs",
    route(async (req, res) => {
      const limit = Math.min(Number(req.query.limit) || 50, 200)
      const { syncRuns } = collections()
      const runs = await syncRuns
        .find({}, { projection: { _id: 0 } })
        .sort({ startedAt: -1 })
        .limit(limit)
        .toArray()

      // The per-property summary the Sync status panel actually renders: the
      // last run and the last *successful* run are different questions, and
      // a property whose latest pull failed still needs its last good one.
      const properties = await listEnabledProperties()
      const latest = await Promise.all(
        properties.map(async property => {
          const [lastRun] = await syncRuns
            .find({ propertyKey: property.key }, { projection: { _id: 0 } })
            .sort({ startedAt: -1 })
            .limit(1)
            .toArray()
          const [lastSuccess] = await syncRuns
            .find(
              { propertyKey: property.key, status: "succeeded" },
              { projection: { _id: 0 } },
            )
            .sort({ startedAt: -1 })
            .limit(1)
            .toArray()
          return {
            propertyKey: property.key,
            label: property.label,
            lastRun: lastRun ?? null,
            lastSuccess: lastSuccess ?? null,
          }
        }),
      )

      res.json({ byProperty: latest, runs })
    }),
  )

  app.post(
    "/api/sync",
    route(async (req, res) => {
      const { from, to, propertyKeys } = req.body ?? {}
      if (from !== undefined && !isDateString(from)) {
        return badRequest(res, "`from` must be a YYYY-MM-DD date")
      }
      if (to !== undefined && !isDateString(to)) {
        return badRequest(res, "`to` must be a YYYY-MM-DD date")
      }
      if (from && to && from > to) return badRequest(res, "`from` must not be after `to`")
      // Not a security control — the app is loopback-only and unauthenticated
      // by design. It stops a typo like {from:'2015-01-01'} from spending the
      // GA4 quota on eleven years of requests.
      if (from && to && dateRange(from, to).length > MAX_SYNC_DAYS) {
        return badRequest(
          res,
          `range is longer than ${MAX_SYNC_DAYS} days; sync it in shorter windows`,
        )
      }
      if (Boolean(from) !== Boolean(to)) {
        return badRequest(res, "`from` and `to` must be given together, or neither")
      }
      if (propertyKeys !== undefined && !Array.isArray(propertyKeys)) {
        return badRequest(res, "`propertyKeys` must be an array of property keys")
      }

      const result = await syncAll({ from, to, propertyKeys })
      // 207 when some properties failed and others succeeded: the body is
      // the full per-property breakdown either way, and a flat 200 would hide
      // a broken property from anything that only checks the status code.
      res.status(result.failed > 0 ? 207 : 200).json(result)
    }),
  )

  return app
}
