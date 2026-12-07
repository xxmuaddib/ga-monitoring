// The per-credential client cache, in its own file because config.js reads the
// key paths once at import time: these tests need a path that does not exist
// yet and then does, so they must set the env before importing either module.

import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

const dir = mkdtempSync(join(tmpdir(), "ga-credential-cache-"))
const secondaryPath = join(dir, "absent-until-written.json")
process.env.GA_SERVICE_ACCOUNT_SECONDARY_JSON_PATH = secondaryPath
process.env.GA_SERVICE_ACCOUNT_JSON_PATH = join(dir, "primary-absent.json")

const { getClient } = await import("../src/ga/client.js")

test("each credential key is cached under its own key, so one missing file never speaks for the other", async () => {
  // One client overall would mean the secondary account's properties being
  // read with the primary account's permissions — every one of them failing
  // on a key that exists but cannot see them.
  const primary = await getClient("primary").then(() => null, err => err.message)
  const secondary = await getClient("secondary").then(() => null, err => err.message)

  assert.match(primary, /credential "primary" not found/)
  assert.match(primary, /GA_SERVICE_ACCOUNT_HOST_PATH/)
  assert.match(secondary, /credential "secondary" not found/)
  assert.match(secondary, /GA_SERVICE_ACCOUNT_SECONDARY_HOST_PATH/)
})

test("a rejection is not memoised, so a key file dropped in later works without a restart", async () => {
  // This is what the design rests on: the secondary key does not exist yet, and
  // the user adding it plus a re-sync has to work on a running container. A
  // cached rejected promise would keep answering "key not found" forever.
  const first = await getClient("secondary").then(() => null, err => err)
  const second = await getClient("secondary").then(() => null, err => err)
  assert.notEqual(first, second, "a memoised rejection would hand back the identical Error object")

  writeFileSync(secondaryPath, "{}")
  // Either it resolves or it fails on the file's *contents* — what it must not
  // do is repeat "not found", which would mean the filesystem was never
  // re-checked.
  const after = await getClient("secondary").then(() => null, err => err.message)
  if (after !== null) assert.doesNotMatch(after, /not found/)

  rmSync(dir, { recursive: true, force: true })
})
