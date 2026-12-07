import assert from "node:assert/strict"
import { test } from "node:test"

import { toDailyDocuments, TOP_LIMIT } from "../src/ga/transform.js"

// Minimal stand-ins for the GA4 runReport response shape.
function coreRow(gaDate, sessions, totalUsers, newUsers) {
  return {
    dimensionValues: [{ value: gaDate }],
    metricValues: [{ value: String(sessions) }, { value: String(totalUsers) }, { value: String(newUsers) }],
  }
}

function breakdownRow(gaDate, key, value) {
  return {
    dimensionValues: [{ value: gaDate }, { value: key }],
    metricValues: [{ value: String(value) }],
  }
}

const empty = { rows: [] }

test("one document per date in the range, in order", () => {
  const docs = toDailyDocuments(
    { core: { rows: [coreRow("20261204", 10, 8, 4)] }, landingPages: empty, sources: empty, events: empty },
    "2026-12-04",
    "2026-12-06",
  )
  assert.deepEqual(
    docs.map(d => d.date),
    ["2026-12-04", "2026-12-05", "2026-12-06"],
  )
})

test("a date GA4 returned no row for is hasData:false with null metrics", () => {
  // The rule the reference script only stated in a comment: an empty result
  // is no data, not a zero. Nulls rather than zeroes so nothing downstream
  // can accidentally average or diff them into a -100%.
  const docs = toDailyDocuments(
    { core: { rows: [coreRow("20261204", 10, 8, 4)] }, landingPages: empty, sources: empty, events: empty },
    "2026-12-04",
    "2026-12-05",
  )
  const [withData, without] = docs

  assert.equal(withData.hasData, true)
  assert.equal(withData.sessions, 10)
  assert.equal(withData.totalUsers, 8)
  assert.equal(withData.newUsers, 4)

  assert.equal(without.hasData, false)
  assert.equal(without.sessions, null)
  assert.equal(without.totalUsers, null)
  assert.equal(without.newUsers, null)
  assert.notEqual(without.sessions, 0)
})

test("an entirely empty response is 90 no-data days, not 90 zeroes", () => {
  const docs = toDailyDocuments(
    { core: empty, landingPages: empty, sources: empty, events: empty },
    "2026-09-08",
    "2026-12-06",
  )
  assert.equal(docs.length, 90)
  assert.equal(docs.every(d => d.hasData === false), true)
  assert.equal(docs.every(d => d.sessions === null), true)
})

test("a genuine zero from GA4 is kept as data", () => {
  const [doc] = toDailyDocuments(
    { core: { rows: [coreRow("20261206", 0, 0, 0)] }, landingPages: empty, sources: empty, events: empty },
    "2026-12-06",
    "2026-12-06",
  )
  assert.equal(doc.hasData, true)
  assert.equal(doc.sessions, 0)
})

test("breakdowns are split by date, sorted descending and capped", () => {
  const landingPages = {
    rows: [
      breakdownRow("20261205", "/", 5),
      breakdownRow("20261206", "/contact", 3),
      breakdownRow("20261206", "/", 42),
      breakdownRow("20261206", "/about", 7),
    ],
  }
  const docs = toDailyDocuments(
    {
      core: { rows: [coreRow("20261205", 5, 5, 5), coreRow("20261206", 52, 40, 20)] },
      landingPages,
      sources: { rows: [breakdownRow("20261206", "google / organic", 30)] },
      events: { rows: [breakdownRow("20261206", "page_view", 99)] },
    },
    "2026-12-05",
    "2026-12-06",
  )

  const sixth = docs.find(d => d.date === "2026-12-06")
  assert.deepEqual(sixth.landingPages, [
    { path: "/", sessions: 42 },
    { path: "/about", sessions: 7 },
    { path: "/contact", sessions: 3 },
  ])
  assert.deepEqual(sixth.sources, [{ sourceMedium: "google / organic", sessions: 30 }])
  assert.deepEqual(sixth.events, [{ eventName: "page_view", eventCount: 99 }])

  const fifth = docs.find(d => d.date === "2026-12-05")
  assert.deepEqual(fifth.landingPages, [{ path: "/", sessions: 5 }], "the 6th's rows do not leak")
})

test("breakdowns are capped per date at the top limit", () => {
  const rows = Array.from({ length: 25 }, (_, i) => breakdownRow("20261206", `/p${i}`, i))
  const [doc] = toDailyDocuments(
    { core: { rows: [coreRow("20261206", 100, 90, 50)] }, landingPages: { rows }, sources: empty, events: empty },
    "2026-12-06",
    "2026-12-06",
  )
  assert.equal(doc.landingPages.length, TOP_LIMIT)
  assert.equal(doc.landingPages[0].path, "/p24", "highest sessions first")
})

test("a no-data date carries empty breakdown arrays, not undefined", () => {
  const [doc] = toDailyDocuments(
    { core: empty, landingPages: empty, sources: empty, events: empty },
    "2026-12-06",
    "2026-12-06",
  )
  assert.deepEqual(doc.landingPages, [])
  assert.deepEqual(doc.sources, [])
  assert.deepEqual(doc.events, [])
})

test("a missing dimension value becomes (not set) rather than crashing", () => {
  const [doc] = toDailyDocuments(
    {
      core: { rows: [coreRow("20261206", 1, 1, 1)] },
      landingPages: { rows: [{ dimensionValues: [{ value: "20261206" }], metricValues: [{ value: "1" }] }] },
      sources: empty,
      events: empty,
    },
    "2026-12-06",
    "2026-12-06",
  )
  assert.deepEqual(doc.landingPages, [{ path: "(not set)", sessions: 1 }])
})

test("a null or absent rows array is handled like an empty one", () => {
  const docs = toDailyDocuments({}, "2026-12-06", "2026-12-06")
  assert.equal(docs.length, 1)
  assert.equal(docs[0].hasData, false)
})
