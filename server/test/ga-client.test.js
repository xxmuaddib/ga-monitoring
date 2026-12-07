import assert from "node:assert/strict"
import { test } from "node:test"

import { config, DEFAULT_CREDENTIAL_KEY } from "../src/config.js"
import { fetchPropertyRange, getClient, resolveCredential } from "../src/ga/client.js"

const property = { key: "skyam", label: "sky.am", ga4PropertyId: "464482359" }

// A stub standing in for BetaAnalyticsDataClient: fetchPropertyRange takes the
// client as an argument precisely so this needs no credential.
function stubClient(responses) {
  const queue = [...responses]
  return { runReport: async () => [queue.shift() ?? { rows: [] }] }
}

const complete = { rows: [{ dimensionValues: [{ value: "20261206" }], metricValues: [] }], rowCount: 1 }

test("a truncated GA4 response fails loudly and names the property", async () => {
  // The design rests on "a date absent from the response has no data", which
  // only holds while the response is complete. The breakdowns order by date
  // ascending, so a response at the row budget loses its most recent dates —
  // which would then store hasData:true with empty breakdowns and render as
  // "no data" for a day that has data. Silent, and in the wrong direction.
  const truncated = { rows: [{ dimensionValues: [{ value: "20261206" }], metricValues: [] }], rowCount: 90000 }
  await assert.rejects(
    () => fetchPropertyRange(property, "2026-12-01", "2026-12-06", stubClient([truncated])),
    err => {
      assert.match(err.message, /truncated/)
      assert.match(err.message, /sky\.am \(properties\/464482359\)/, "the property must be named")
      assert.match(err.message, /1 of 90000 rows/)
      return true
    },
  )
})

test("a complete response passes through, and a missing rowCount is not a truncation", async () => {
  const noRowCount = { rows: [{ dimensionValues: [{ value: "20261206" }], metricValues: [] }] }
  const result = await fetchPropertyRange(
    property,
    "2026-12-06",
    "2026-12-06",
    stubClient([complete, noRowCount, { rows: [] }, { rows: [], rowCount: 0 }]),
  )
  assert.equal(result.core.rows.length, 1)
  assert.equal(result.sources.rows.length, 0)
})

test("each credential key resolves to its own key file and its own .env variable", () => {
  const primary = resolveCredential("primary")
  const secondary = resolveCredential("secondary")

  assert.equal(primary.path, "/run/secrets/ga-service-account.json")
  assert.equal(primary.hostPathVar, "GA_SERVICE_ACCOUNT_HOST_PATH")
  assert.equal(secondary.path, "/run/secrets/ga-service-account-secondary.json")
  assert.equal(secondary.hostPathVar, "GA_SERVICE_ACCOUNT_SECONDARY_HOST_PATH")
  // Two accounts means two distinct files; sharing one would make the second
  // account's properties fail with the first account's permissions.
  assert.notEqual(primary.path, secondary.path)
})

test("a property with no credentialKey is on the primary credential", () => {
  // No migration: rows seeded before credentialKey existed carry neither the
  // field nor a value, and seedProperties() is $setOnInsert-only so it could
  // not backfill them. The default has to hold in code.
  assert.equal(DEFAULT_CREDENTIAL_KEY, "primary")
  assert.equal(resolveCredential(undefined).key, "primary")
  assert.equal(resolveCredential(undefined).path, config.credentials.primary.path)
  assert.equal(resolveCredential(null).key, "primary")
})

test("an unknown credentialKey names the key and the known ones, and reaches no GA call", async () => {
  const rogue = { key: "rogue", label: "rogue.example", ga4PropertyId: "1", credentialKey: "tertiary" }

  // Through getClient directly...
  await assert.rejects(
    () => getClient("tertiary"),
    err => {
      assert.match(err.message, /Unknown credentialKey "tertiary"/)
      assert.match(err.message, /primary, secondary/, "the known keys must be listed")
      return true
    },
  )

  // ...and through the path a sync actually takes, with no stub client to fall
  // back on. syncProperty turns this into that property's stored failure, so
  // one mistyped row never takes the other properties' pulls down with it.
  await assert.rejects(() => fetchPropertyRange(rogue, "2026-12-06", "2026-12-06"), /Unknown credentialKey/)
})

test("a property with no GA4 property id fails loudly rather than storing no-data days", async () => {
  // helioratech.net is seeded without an id until GA4 issues one. An empty
  // response for a property we never asked about would otherwise be written
  // as 90 no-data days — indistinguishable from a dead site.
  const noId = { key: "helioratech", label: "helioratech.net", ga4PropertyId: null, credentialKey: "secondary" }
  await assert.rejects(
    // The stub would answer happily; the guard has to fire before any request.
    () => fetchPropertyRange(noId, "2026-12-01", "2026-12-06", stubClient([complete])),
    err => {
      assert.match(err.message, /property id is not configured for helioratech\.net/)
      assert.match(err.message, /properties collection/, "it must say where to put the id")
      return true
    },
  )
})
