import assert from "node:assert/strict"
import { test } from "node:test"

// config.js reads the environment at import time, so these are set before the
// dynamic import below rather than at the top of the file.
process.env.COLLECTOR_TIMEZONE = "Asia/Yerevan"
process.env.BACKFILL_DAYS = "90"
process.env.REFETCH_DAYS = "3"

const { backfillWindow, dailyWindow, lastFullDay, storeOperation } = await import("../src/sync.js")
const { dateRange } = await import("../src/lib/dates.js")

test("lastFullDay is yesterday in the collector's timezone, not the host's", () => {
  // 22:30 UTC on the 6th is already the 7th in Yerevan (UTC+4), so the last
  // full day is the 6th there while a UTC-based collector would still say the
  // 5th. The daily cron fires at 09:00 Yerevan and must agree with Yerevan.
  assert.equal(lastFullDay(new Date("2026-12-06T22:30:00Z")), "2026-12-06")
  assert.equal(lastFullDay(new Date("2026-12-07T05:00:00Z")), "2026-12-06")
  // 23:00 UTC on the 7th is the 8th in Yerevan, so yesterday there is the 7th.
  assert.equal(lastFullDay(new Date("2026-12-07T23:00:00Z")), "2026-12-07")
})

test("the daily window re-fetches the trailing REFETCH_DAYS, not just yesterday", () => {
  // GA4 revises the last couple of days, so pulling only yesterday would
  // freeze a stale figure for the two days before it.
  assert.deepEqual(dailyWindow(new Date("2026-12-07T05:00:00Z")), {
    from: "2026-12-04",
    to: "2026-12-06",
  })
})

test("the backfill window is BACKFILL_DAYS long, inclusive of both ends", () => {
  const window = backfillWindow(new Date("2026-12-07T05:00:00Z"))
  assert.deepEqual(window, { from: "2026-09-08", to: "2026-12-06" })
  assert.equal(dateRange(window.from, window.to).length, 90)
})

test("a no-data pull is written only where nothing is stored yet", () => {
  // GA4's event-data retention defaults to two months while BACKFILL_DAYS is
  // 90, so re-running the backfill window legitimately returns no rows for the
  // oldest ~30 days. A plain $set would downgrade hasData:true → false and
  // erase the history this app exists to accumulate.
  const absent = storeOperation("skyam", {
    date: "2026-09-10",
    hasData: false,
    sessions: null,
  })
  assert.deepEqual(absent.updateOne.filter, { propertyKey: "skyam", date: "2026-09-10" })
  assert.ok(absent.updateOne.upsert)
  assert.ok(absent.updateOne.update.$setOnInsert, "no-data must never overwrite")
  assert.equal(absent.updateOne.update.$set, undefined)
})

test("a pull with data always overwrites, so a re-sync corrects a stored date", () => {
  const present = storeOperation("skyam", { date: "2026-12-06", hasData: true, sessions: 7 })
  assert.deepEqual(present.updateOne.filter, { propertyKey: "skyam", date: "2026-12-06" })
  assert.equal(present.updateOne.update.$set.sessions, 7)
  assert.equal(present.updateOne.update.$setOnInsert, undefined)
})
