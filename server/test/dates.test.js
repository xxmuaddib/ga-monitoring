import assert from "node:assert/strict"
import { test } from "node:test"

import {
  addDays,
  dateRange,
  fromGaDate,
  isDateString,
  todayInTimezone,
} from "../src/lib/dates.js"

test("isDateString accepts real dates and rejects impossible ones", () => {
  assert.equal(isDateString("2026-12-06"), true)
  assert.equal(isDateString("2024-02-29"), true, "2024 is a leap year")
  assert.equal(isDateString("2026-02-30"), false)
  assert.equal(isDateString("2026-13-01"), false)
  assert.equal(isDateString("2026-12-6"), false)
  assert.equal(isDateString("20261206"), false)
  assert.equal(isDateString(20261206), false)
  assert.equal(isDateString(null), false)
})

test("addDays crosses month, year and DST boundaries without drifting", () => {
  assert.equal(addDays("2026-12-06", -1), "2026-12-05")
  assert.equal(addDays("2026-01-01", -1), "2025-12-31")
  assert.equal(addDays("2026-03-01", -1), "2026-02-28")
  assert.equal(addDays("2024-03-01", -1), "2024-02-29")
  // Europe/Yerevan has no DST, but the arithmetic is UTC-based anyway: a
  // 23-hour local day must not move the date by two.
  assert.equal(addDays("2026-03-29", -1), "2026-03-28")
  assert.equal(addDays("2026-12-06", -7), "2026-11-29")
  assert.equal(addDays("2026-12-06", -28), "2026-11-08")
})

test("dateRange is inclusive on both ends and empty when reversed", () => {
  assert.deepEqual(dateRange("2026-12-04", "2026-12-06"), [
    "2026-12-04",
    "2026-12-05",
    "2026-12-06",
  ])
  assert.equal(dateRange("2026-12-06", "2026-12-06").length, 1)
  assert.equal(dateRange("2026-09-08", "2026-12-06").length, 90)
  assert.deepEqual(dateRange("2026-12-06", "2026-12-04"), [])
})

test("fromGaDate converts the GA4 date dimension and rejects anything else", () => {
  assert.equal(fromGaDate("20261206"), "2026-12-06")
  assert.throws(() => fromGaDate("2026-12-06"), /Unexpected GA4 date/)
  assert.throws(() => fromGaDate(""), /Unexpected GA4 date/)
  assert.throws(() => fromGaDate(undefined), /Unexpected GA4 date/)
})

test("todayInTimezone reads the date in the named zone, not the host's", () => {
  // 2026-12-06T22:30Z is already the 7th in Yerevan (UTC+4) and still the
  // 6th in UTC. This is the bug the collector's 09:00 Yerevan cron would hit
  // if it used the container clock.
  const instant = new Date("2026-12-06T22:30:00Z")
  assert.equal(todayInTimezone("Asia/Yerevan", instant), "2026-12-07")
  assert.equal(todayInTimezone("UTC", instant), "2026-12-06")
})
