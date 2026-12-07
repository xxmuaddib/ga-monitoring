// Every tunable the api and the collector share, read once at import time.
// Nothing here has a secret in it — the service-account key is a file path,
// never the key material.

function int(name, fallback) {
  const raw = process.env[name]
  if (raw === undefined || raw === "") return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`${name} must be a positive integer, got ${JSON.stringify(raw)}`)
  }
  return n
}

export const config = {
  mongoUrl: process.env.MONGO_URL ?? "mongodb://mongo:27017",
  mongoDb: process.env.MONGO_DB ?? "ga_monitoring",
  apiPort: int("API_PORT", 4000),
  keyFilename:
    process.env.GA_SERVICE_ACCOUNT_JSON_PATH ?? "/run/secrets/ga-service-account.json",
  backfillDays: int("BACKFILL_DAYS", 90),
  refetchDays: int("REFETCH_DAYS", 3),
  collectorCron: process.env.COLLECTOR_CRON ?? "0 9 * * *",
  collectorTimezone: process.env.COLLECTOR_TIMEZONE ?? "Asia/Yerevan",
  runOnBoot: (process.env.RUN_ON_BOOT ?? "true") !== "false",
}
