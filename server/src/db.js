// The one place a Mongo connection is opened. Both entrypoints call connect()
// once at boot; nothing else constructs a MongoClient.

import { MongoClient } from "mongodb"

import { config } from "./config.js"

let client = null
let db = null

export async function connect() {
  if (db) return db
  client = new MongoClient(config.mongoUrl)
  await client.connect()
  db = client.db(config.mongoDb)
  await ensureIndexes(db)
  return db
}

export function collections(database = db) {
  if (!database) throw new Error("connect() must be awaited before collections()")
  return {
    properties: database.collection("properties"),
    dailyMetrics: database.collection("dailyMetrics"),
    syncRuns: database.collection("syncRuns"),
  }
}

async function ensureIndexes(database) {
  const { properties, dailyMetrics, syncRuns } = collections(database)
  await properties.createIndex({ key: 1 }, { unique: true })
  // The upsert key. Acceptance criterion 6 rests on this: re-syncing a date
  // that is already stored updates it instead of adding a second document.
  await dailyMetrics.createIndex({ propertyKey: 1, date: 1 }, { unique: true })
  await dailyMetrics.createIndex({ date: 1 })
  await syncRuns.createIndex({ startedAt: -1 })
  await syncRuns.createIndex({ propertyKey: 1, startedAt: -1 })
}

export async function close() {
  if (client) await client.close()
  client = null
  db = null
}
