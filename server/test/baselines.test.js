import assert from "node:assert/strict"
import { test } from "node:test"

import {
  baselineDates,
  buildOverviewRow,
  isFlagged,
  MOVEMENT_THRESHOLD,
  pctChange,
  trailingAverage,
} from "../src/lib/baselines.js"

const property = {
  key: "skyam",
  label: "sky.am",
  siteUrl: "https://sky.am",
  consentGated: true,
}

function day(date, sessions, totalUsers = sessions, newUsers = sessions) {
  return { date, hasData: true, sessions, totalUsers, newUsers }
}

function noData(date) {
  return { date, hasData: false, sessions: null, totalUsers: null, newUsers: null }
}

test("baselineDates matches the three baselines the daily routine established", () => {
  assert.deepEqual(baselineDates("2026-12-06"), {
    priorDay: "2026-12-05",
    sameWeekdayPriorWeek: "2026-11-29",
    trailing28: { start: "2026-11-08", end: "2026-12-05" },
  })
})

test("the trailing window never includes the target day itself", () => {
  const { trailing28 } = baselineDates("2026-12-06")
  assert.ok(trailing28.end < "2026-12-06")
})

test("pctChange returns null rather than a number when the baseline cannot support one", () => {
  assert.equal(pctChange(150, 100), 0.5)
  assert.equal(pctChange(50, 100), -0.5)
  assert.equal(pctChange(0, 0), 0, "0 against 0 is no change, not a drop")
  assert.equal(pctChange(10, 0), null, "growth from a zero baseline is not a percentage")
  assert.equal(pctChange(10, null), null)
  assert.equal(pctChange(10, undefined), null)
})

test("isFlagged triggers at exactly +/-25% and not inside it", () => {
  assert.equal(MOVEMENT_THRESHOLD, 0.25)
  assert.equal(isFlagged(0.25), true)
  assert.equal(isFlagged(-0.25), true)
  assert.equal(isFlagged(0.2499), false)
  assert.equal(isFlagged(null), false, "an uncomputable delta is not a movement")
})

test("trailingAverage divides by days with data, not by the window length", () => {
  // 14 real days of 100 in a 28-day window. Dividing by 28 would report an
  // average of 50 and invent a 100% rise for a flat site.
  const docs = [
    ...Array.from({ length: 14 }, (_, i) => day(`2026-11-${String(i + 8).padStart(2, "0")}`, 100)),
    ...Array.from({ length: 14 }, (_, i) => noData(`2026-11-${String(i + 22).padStart(2, "0")}`)),
  ]
  const avg = trailingAverage(docs)
  assert.equal(avg.sessions, 100)
  assert.equal(avg.daysWithData, 14)
  assert.equal(avg.daysInWindow, 28)
})

test("trailingAverage is null when the window holds no data at all", () => {
  assert.equal(trailingAverage([]), null)
  assert.equal(trailingAverage([noData("2026-12-01"), noData("2026-12-02")]), null)
})

test("a target day with no data yields no metrics and no deltas", () => {
  const row = buildOverviewRow({
    property,
    date: "2026-12-06",
    today: noData("2026-12-06"),
    priorDay: day("2026-12-05", 400),
    sameWeekdayPriorWeek: day("2026-11-29", 400),
    trailingDocs: [day("2026-11-20", 400)],
  })
  assert.equal(row.hasData, false)
  assert.equal(row.metrics, null, "no metric object at all, so nothing can render a 0")
})

test("a missing target document is treated the same as an explicit no-data one", () => {
  for (const today of [null, undefined, { date: "2026-12-06" }]) {
    const row = buildOverviewRow({ property, date: "2026-12-06", today })
    assert.equal(row.hasData, false)
    assert.equal(row.metrics, null)
  }
})

test("a no-data baseline produces a null delta, never -100%", () => {
  const row = buildOverviewRow({
    property,
    date: "2026-12-06",
    today: day("2026-12-06", 100),
    priorDay: noData("2026-12-05"),
    sameWeekdayPriorWeek: day("2026-11-29", 80),
    trailingDocs: [noData("2026-11-20"), noData("2026-11-21")],
  })
  assert.equal(row.hasData, true)
  assert.equal(row.metrics.sessions.value, 100)
  assert.equal(row.metrics.sessions.priorDay.baseline, null)
  assert.equal(row.metrics.sessions.priorDay.pct, null)
  assert.equal(row.metrics.sessions.priorDay.flagged, false)
  assert.equal(row.metrics.sessions.trailing28.pct, null, "an empty window is not a zero baseline")
  assert.equal(row.metrics.sessions.sameWeekdayPriorWeek.pct, 0.25)
  assert.equal(row.metrics.sessions.sameWeekdayPriorWeek.flagged, true)
  assert.equal(row.baselineCoverage.priorDay, false)
  assert.equal(row.baselineCoverage.trailing28DaysWithData, 0)
})

test("a real zero on a day that has data is still a real zero", () => {
  // The distinction the whole rule rests on: GA4 reporting 0 sessions for a
  // day it does have data for is a genuine -100%, and must not be hidden.
  const row = buildOverviewRow({
    property,
    date: "2026-12-06",
    today: day("2026-12-06", 0),
    priorDay: day("2026-12-05", 120),
    trailingDocs: [day("2026-11-20", 100)],
  })
  assert.equal(row.hasData, true)
  assert.equal(row.metrics.sessions.value, 0)
  assert.equal(row.metrics.sessions.priorDay.pct, -1)
  assert.equal(row.metrics.sessions.priorDay.flagged, true)
})

test("the consent-gated flag reaches the row so the card can be labelled", () => {
  const gated = buildOverviewRow({ property, date: "2026-12-06", today: day("2026-12-06", 10) })
  assert.equal(gated.consentGated, true)
  const plain = buildOverviewRow({
    property: { ...property, key: "skydental", consentGated: false },
    date: "2026-12-06",
    today: day("2026-12-06", 10),
  })
  assert.equal(plain.consentGated, false)
})

test("a baseline that was a real zero is distinguishable from an absent one", () => {
  // The no-data rule, pointed the other way. A prior day that measured 0 and a
  // prior day GA4 returned nothing for both give pct: null, and rendering both
  // as "no data" would lie about the first — a site recovering 0 → 50 sessions
  // would read as "no data" and never be flagged.
  const recovering = buildOverviewRow({
    property,
    date: "2026-12-06",
    today: day("2026-12-06", 50),
    priorDay: day("2026-12-05", 0),
    trailingDocs: [day("2026-11-20", 40)],
  })
  const absent = buildOverviewRow({
    property,
    date: "2026-12-06",
    today: day("2026-12-06", 50),
    priorDay: noData("2026-12-05"),
    trailingDocs: [day("2026-11-20", 40)],
  })

  const fromZero = recovering.metrics.sessions.priorDay
  const fromNothing = absent.metrics.sessions.priorDay
  assert.equal(fromZero.pct, null, "there is no percentage from a zero baseline")
  assert.equal(fromNothing.pct, null)
  assert.equal(fromZero.baselinePresent, true, "0 sessions is a measurement")
  assert.equal(fromNothing.baselinePresent, false, "no rows is not a measurement")
  assert.equal(recovering.baselineCoverage.priorDay, true)
  assert.equal(absent.baselineCoverage.priorDay, false)
})

test("a real zero today against a real baseline is still a flagged -100%", () => {
  // The inverse guard: the no-data rule must not be over-applied and swallow a
  // genuine collapse.
  const row = buildOverviewRow({
    property,
    date: "2026-12-06",
    today: day("2026-12-06", 0),
    priorDay: day("2026-12-05", 100),
    trailingDocs: [day("2026-11-20", 100)],
  })
  const { pct, flagged, baselinePresent } = row.metrics.sessions.priorDay
  assert.equal(pct, -1)
  assert.equal(flagged, true)
  assert.equal(baselinePresent, true)
})
