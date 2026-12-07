// `api` service entrypoint. The only process that serves HTTP.

import { createApp } from "./app.js"
import { config } from "./config.js"
import { connect } from "./db.js"
import { seedProperties } from "./seed.js"

const db = await connect()
console.log(`[api] connected to ${config.mongoDb}`)

// The api seeds, not the collector: the api is the service that must be able
// to answer /api/properties the moment it is up, and seeding is idempotent.
const properties = await seedProperties()
console.log(`[api] ${properties.length} properties: ${properties.map(p => p.key).join(", ")}`)

createApp().listen(config.apiPort, () => {
  console.log(`[api] listening on ${config.apiPort}`)
})

process.on("SIGTERM", () => process.exit(0))
process.on("SIGINT", () => process.exit(0))

export { db }
