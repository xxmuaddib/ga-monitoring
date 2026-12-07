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

// The service accounts, keyed the way a `properties` row names one in its
// `credentialKey` field. Two accounts today; a third is an entry here plus a
// mount in docker-compose.yml, and no call site changes — which rows use it is
// the rows' business, not this file's.
//
// `hostPathVar` is the `.env` variable the user sets, and it is what the "key
// not found" error names: the in-container path is a compose detail, the host
// path is the thing they control. Still paths only, never key material.
const CREDENTIALS = {
  primary: {
    path: process.env.GA_SERVICE_ACCOUNT_JSON_PATH ?? "/run/secrets/ga-service-account.json",
    hostPathVar: "GA_SERVICE_ACCOUNT_HOST_PATH",
  },
  secondary: {
    path:
      process.env.GA_SERVICE_ACCOUNT_SECONDARY_JSON_PATH ??
      "/run/secrets/ga-service-account-secondary.json",
    hostPathVar: "GA_SERVICE_ACCOUNT_SECONDARY_HOST_PATH",
  },
}

// A row written before `credentialKey` existed is on the original account, so
// the default lives in code and no install needs a migration — which is just
// as well, since seedProperties() is $setOnInsert-only and could not backfill
// the field onto an existing row anyway.
export const DEFAULT_CREDENTIAL_KEY = "primary"

export const config = {
  mongoUrl: process.env.MONGO_URL ?? "mongodb://mongo:27017",
  mongoDb: process.env.MONGO_DB ?? "ga_monitoring",
  apiPort: int("API_PORT", 4000),
  credentials: CREDENTIALS,
  backfillDays: int("BACKFILL_DAYS", 90),
  refetchDays: int("REFETCH_DAYS", 3),
  collectorCron: process.env.COLLECTOR_CRON ?? "0 9 * * *",
  collectorTimezone: process.env.COLLECTOR_TIMEZONE ?? "Asia/Yerevan",
  runOnBoot: (process.env.RUN_ON_BOOT ?? "true") !== "false",
}
