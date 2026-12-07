import assert from "node:assert/strict"
import { test } from "node:test"

import { fetchPropertyRange } from "../src/ga/client.js"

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
