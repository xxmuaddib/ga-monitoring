// `collector` service entrypoint: the one-off boot pull, then the daily cron.
//
// The only container the service-account key is mounted into. It serves no
// HTTP and is not reachable from the dashboard.

import cron from "node-cron"

import { config } from "./config.js"
import { connect } from "./db.js"
import { seedProperties } from "./seed.js"
import { dailyWindow, syncAll, syncOnBoot } from "./sync.js"

await connect()
// Belt and braces: the api seeds too, but the collector must not sit idle
// just because it won the startup race.
await seedProperties()
const keyPaths = Object.entries(config.credentials)
  .map(([key, { path }]) => `${key}=${path}`)
  .join(" ")
console.log(
  `[collector] keys: ${keyPaths} cron="${config.collectorCron}" tz=${config.collectorTimezone}`,
)

function report(prefix, results) {
  for (const result of results) {
    if (result.status === "failed") {
      console.error(`[collector] ${prefix} ${result.propertyKey} FAILED: ${result.error}`)
    } else {
      console.log(
        `[collector] ${prefix} ${result.propertyKey} ok — ${result.datesWithData}/${result.datesRequested} dates with data, ` +
          `${result.upserted} inserted, ${result.modified} updated`,
      )
    }
  }
}

if (config.runOnBoot) {
  const { results, failed } = await syncOnBoot()
  report("boot", results)
  // Logged, not thrown: a property that is broken today must not stop the
  // cron from running tomorrow, and the failure is already stored in
  // syncRuns where the dashboard shows it.
  if (failed > 0) console.error(`[collector] boot pull: ${failed} property(ies) failed`)
}

cron.schedule(
  config.collectorCron,
  async () => {
    const window = dailyWindow()
    console.log(`[collector] daily pull ${window.from}..${window.to}`)
    try {
      const { results, failed } = await syncAll(window)
      report("daily", results)
      if (failed > 0) console.error(`[collector] daily pull: ${failed} property(ies) failed`)
    } catch (err) {
      console.error("[collector] daily pull threw:", err)
    }
  },
  { timezone: config.collectorTimezone },
)

console.log("[collector] scheduled; waiting")

process.on("SIGTERM", () => process.exit(0))
process.on("SIGINT", () => process.exit(0))
