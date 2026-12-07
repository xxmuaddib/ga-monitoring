// The only module that talks to the GA4 Data API.
//
// Failures name the property and carry GA's own message, matching the
// reference script (report.js:221). The caller stores that text in a syncRuns
// document so a broken property is visible in the UI rather than being a line
// lost in a container log.

import { existsSync } from "node:fs"

import { config, DEFAULT_CREDENTIAL_KEY } from "../config.js"
import { TOP_LIMIT } from "./transform.js"

const CORE_METRICS = [{ name: "sessions" }, { name: "totalUsers" }, { name: "newUsers" }]

// One client per credential key, not one client overall: the properties are
// split across two service accounts, and each account can only read its own.
const clientPromises = new Map()

/**
 * The key-file path for a credential key, or a throw naming the unknown key.
 *
 * Resolving the key before any GA call means a row with a typo'd
 * `credentialKey` fails as that property's stored syncRuns failure, not as a
 * crash that takes the other properties' pulls down with it.
 */
export function resolveCredential(credentialKey) {
  const key = credentialKey ?? DEFAULT_CREDENTIAL_KEY
  const credential = config.credentials[key]
  if (!credential) {
    throw new Error(
      `Unknown credentialKey ${JSON.stringify(key)}. ` +
        `Known credentials: ${Object.keys(config.credentials).join(", ")}. ` +
        `Fix the property's credentialKey in the properties collection, ` +
        `or add the credential to server/src/config.js.`,
    )
  }
  return { key, ...credential }
}

export async function getClient(credentialKey) {
  const { key, path, hostPathVar } = resolveCredential(credentialKey)
  if (!clientPromises.has(key)) {
    const promise = (async () => {
      if (!existsSync(path)) {
        throw new Error(
          `GA4 service-account key for credential "${key}" not found at ${path}. ` +
            `Set ${hostPathVar} in .env and check the bind mount in docker-compose.yml.`,
        )
      }
      const { BetaAnalyticsDataClient } = await import("@google-analytics/data")
      return new BetaAnalyticsDataClient({ keyFilename: path })
    })()
    // A rejection must not be memoised. The second key file legitimately does
    // not exist yet, so dropping it in and re-syncing has to work without
    // restarting the container — a cached rejected promise would keep failing
    // with "key not found" long after the key was there.
    promise.catch(() => clientPromises.delete(key))
    clientPromises.set(key, promise)
  }
  return clientPromises.get(key)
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
 *
 * The credential comes from the property's own `credentialKey`, the same way
 * the property id does. `client` stays supported so the tests can pass a stub.
 */
export async function fetchPropertyRange(property, from, to, client) {
  // A property with no GA4 id is a stored failure, never a successful run and
  // never a zero: an empty response from a property we never asked about would
  // otherwise be written as 90 no-data days, which reads as a dead site rather
  // than as a row that is not finished being set up.
  if (!property.ga4PropertyId) {
    throw new Error(
      `GA4 property id is not configured for ${property.label}. ` +
        `Set ga4PropertyId on its row in the properties collection ` +
        `(seeded in server/src/seed.js) and re-sync.`,
    )
  }
  const ga = client ?? (await getClient(property.credentialKey))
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
