// The only module that talks to the GA4 Data API.
//
// Failures name the property and carry GA's own message, matching the
// reference script (report.js:221). The caller stores that text in a syncRuns
// document so a broken property is visible in the UI rather than being a line
// lost in a container log.

import { existsSync } from "node:fs"

import { config } from "../config.js"
import { TOP_LIMIT } from "./transform.js"

const CORE_METRICS = [{ name: "sessions" }, { name: "totalUsers" }, { name: "newUsers" }]

let clientPromise = null

export async function getClient() {
  if (!clientPromise) {
    clientPromise = (async () => {
      if (!existsSync(config.keyFilename)) {
        throw new Error(
          `GA4 service-account key not found at ${config.keyFilename}. ` +
            `Set GA_SERVICE_ACCOUNT_HOST_PATH in .env and check the collector's bind mount.`,
        )
      }
      const { BetaAnalyticsDataClient } = await import("@google-analytics/data")
      return new BetaAnalyticsDataClient({ keyFilename: config.keyFilename })
    })()
  }
  return clientPromise
}

const ROW_LIMIT = 100000

// The whole design rests on "a date absent from the response has no data".
// That is only true while the response is complete — the breakdowns order by
// date ascending, so a property that exceeds the row budget silently loses its
// most recent dates, and those dates would then store hasData:true with empty
// breakdowns and render as "no data for this date" for a day that has data.
// So a truncated response is a failure: it lands in syncRuns where it is
// visible, the same way a GA error does. Paging with `offset` is the thorough
// answer if a property ever gets this big; the assertion is what makes the
// current shape trustworthy rather than assumed.
function assertComplete(response, property) {
  const returned = response.rows?.length ?? 0
  const total = Number(response.rowCount ?? returned)
  if (total > returned) {
    throw new Error(
      `GA4 response truncated for ${property.label} (properties/${property.ga4PropertyId}): ` +
        `${returned} of ${total} rows returned at limit ${ROW_LIMIT}. ` +
        `Sync a shorter date range, or add offset paging to ga/client.js.`,
    )
  }
  return response
}

async function runReport(client, property, body) {
  let response
  try {
    ;[response] = await client.runReport({
      property: `properties/${property.ga4PropertyId}`,
      ...body,
    })
  } catch (err) {
    throw new Error(
      `GA4 request failed for ${property.label} (properties/${property.ga4PropertyId}): ${err.message}`,
    )
  }
  return assertComplete(response, property)
}

/**
 * Four requests covering the whole date range for one property. Each carries
 * the `date` dimension so one response spans every day asked for.
 */
export async function fetchPropertyRange(property, from, to, client) {
  const ga = client ?? (await getClient())
  const dateRanges = [{ startDate: from, endDate: to }]

  const breakdown = (dimension, metric) => ({
    dateRanges,
    dimensions: [{ name: "date" }, { name: dimension }],
    metrics: [{ name: metric }],
    orderBys: [{ dimension: { dimensionName: "date" } }, { metric: { metricName: metric }, desc: true }],
    // The transform caps each date at TOP_LIMIT; the request limit is the
    // API's row budget across all dates, so it has to be generous. A response
    // that hits it is rejected by assertComplete rather than quietly short.
    limit: ROW_LIMIT,
  })

  // Sequential, not Promise.all: the first failure should surface as itself
  // rather than racing three siblings, and a 90-day backfill is four calls.
  const core = await runReport(ga, property, {
    dateRanges,
    dimensions: [{ name: "date" }],
    metrics: CORE_METRICS,
    orderBys: [{ dimension: { dimensionName: "date" } }],
    limit: ROW_LIMIT,
  })
  const landingPages = await runReport(ga, property, breakdown("landingPage", "sessions"))
  const sources = await runReport(ga, property, breakdown("sessionSourceMedium", "sessions"))
  const events = await runReport(ga, property, breakdown("eventName", "eventCount"))

  return { core, landingPages, sources, events }
}

export { TOP_LIMIT }
