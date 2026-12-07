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

async function runReport(client, property, body) {
  try {
    const [response] = await client.runReport({
      property: `properties/${property.ga4PropertyId}`,
      ...body,
    })
    return response
  } catch (err) {
    throw new Error(
      `GA4 request failed for ${property.label} (properties/${property.ga4PropertyId}): ${err.message}`,
    )
  }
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
    // API's row budget across all dates, so it has to be generous.
    limit: 100000,
  })

  // Sequential, not Promise.all: the first failure should surface as itself
  // rather than racing three siblings, and a 90-day backfill is four calls.
  const core = await runReport(ga, property, {
    dateRanges,
    dimensions: [{ name: "date" }],
    metrics: CORE_METRICS,
    orderBys: [{ dimension: { dimensionName: "date" } }],
    limit: 100000,
  })
  const landingPages = await runReport(ga, property, breakdown("landingPage", "sessions"))
  const sources = await runReport(ga, property, breakdown("sessionSourceMedium", "sessions"))
  const events = await runReport(ga, property, breakdown("eventName", "eventCount"))

  return { core, landingPages, sources, events }
}

export { TOP_LIMIT }
