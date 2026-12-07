// One-off pull from a shell, for onboarding a property or re-pulling a range
// without waiting for the cron:
//
//   docker compose exec collector npm run sync -- --from 2026-09-01 --to 2026-12-06
//   docker compose exec collector npm run sync -- --property skydental
//
// Exits non-zero if any property failed, so it is usable from a script.

import { close, connect } from "./db.js"
import { seedProperties } from "./seed.js"
import { backfillWindow, syncAll } from "./sync.js"

function parseArgs(argv) {
  const args = { propertyKeys: undefined }
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i]
    const value = argv[i + 1]
    if (flag === "--from") {
      args.from = value
    } else if (flag === "--to") {
      args.to = value
    } else if (flag === "--property") {
      args.propertyKeys = [...(args.propertyKeys ?? []), value]
    } else {
      throw new Error(`Unknown argument ${flag}`)
    }
    i += 1
  }
  return args
}

const args = parseArgs(process.argv.slice(2))
await connect()
await seedProperties()

// No range given means the full backfill window — the common case for
// onboarding a new property.
const window = args.from && args.to ? { from: args.from, to: args.to } : backfillWindow()
const result = await syncAll({ ...window, propertyKeys: args.propertyKeys })

console.log(JSON.stringify(result, null, 2))
await close()
process.exit(result.failed > 0 ? 1 : 0)
