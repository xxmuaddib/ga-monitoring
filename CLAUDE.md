# GA Monitoring

A standing dashboard for the GA4 numbers that used to be a daily one-off text
report. It replaces nothing yet: the `Daily analytics report — sky.am +
sky-dental.am` routine keeps running until a separate task retires it.

Nothing in this repo touches the dental platform, its stack, its Mongo or its
ports. It is a separate compose project with its own volume.

## The stack

| Service | What it is |
|---|---|
| `mongo` | Mongo 7, named volume `mongo-data`, **not published to the host** |
| `api` | Express, Node 22, ESM — the only thing that talks to Mongo |
| `collector` | the GA4 puller: a backfill on boot, then a daily cron |
| `web` | React 19 + Vite, built and served by nginx, `/api` proxied to `api` |

`api` and `collector` are the same image (`server/`) with different commands,
so the GA fetch and the baseline arithmetic exist in exactly one place.

The dashboard is the only published port, and it is bound to `127.0.0.1`:
`http://localhost:8099` by default. **There is no auth.** That is deliberate
and only safe because it binds to loopback — if this is ever hosted, login
comes first.

```
docker compose up -d --build     # the user runs this, not an agent
docker compose logs -f collector
docker compose exec mongo mongosh ga_monitoring
cd server && npm test
```

`.env` must exist before any of those, `docker compose ps` included — both key
mounts use the `${...:?...}` form on purpose, because a silently empty mount
looks like a GA auth bug. Two compose details are load-bearing and
should not be "cleaned up": there is **no top-level `name:`** (it needs Compose
v2.3.3+ and this machine has v2.1.1, which rejects the whole file — the project
name comes from `COMPOSE_PROJECT_NAME` in `.env` instead, which is what keeps
the volume `ga-monitoring_mongo-data` in a clone whose directory is named
something else), and `COLLECTOR_CRON` is **quoted** in `.env` (Compose's parser
cannot read an unquoted value containing `*`). Tests do not ship in the image
(`server/Dockerfile` copies `src` only), so they run on the checkout.

## The credentials — two accounts, never committed

The monitored properties do not all live under one Google account, so a
service-account key is **not** a global: a `properties` row names the
credential it needs in `credentialKey`, exactly the way it names its
`ga4PropertyId`. Two keys today (SKY-1245):

| `credentialKey` | `.env` host path | in-container path |
|---|---|---|
| `primary` | `GA_SERVICE_ACCOUNT_HOST_PATH` → `~/.config/sky-analytics/ga-service-account.json` | `/run/secrets/ga-service-account.json` |
| `secondary` | `GA_SERVICE_ACCOUNT_SECONDARY_HOST_PATH` → `~/.config/sky-analytics/ga-service-account-heliora.json` | `/run/secrets/ga-service-account-secondary.json` |

Compose bind-mounts **both read-only** into `api` and `collector` — `api`
needs them because `POST /api/sync` reaches GA4. The in-container names stay
generic; which Google account a key belongs to is a fact about the host path,
so it lives in `.env` and not in compose.

Three things follow, and all three are deliberate:

- A row with **no** `credentialKey` is on `primary`
  (`server/src/config.js:40`), so an existing install needs no migration —
  and could not have one, since `seedProperties()` is `$setOnInsert`-only.
- A third account is an entry in `CREDENTIALS` (`server/src/config.js:23`)
  plus a mount. `getClient(credentialKey)` memoises **one client per key**
  (`server/src/ga/client.js:40`); a failure is deliberately not memoised, so
  dropping a missing key file in and re-syncing works without a restart.
- Both mounts use the required `:?` form for the same reason the first one
  always did: a silently empty mount looks like a GA auth bug. So `.env` must
  carry `GA_SERVICE_ACCOUNT_SECONDARY_HOST_PATH`, pointing at a file that
  exists, before **any** compose command, `ps` included. An empty placeholder
  satisfies compose and the resulting auth failure then lands in `syncRuns`,
  where it is visible — which is the right place for it. Both host paths are
  **absolute**, as `.env.example` has them: tilde expansion on a substituted
  bind-mount source is Compose-version dependent, and a `~` that does not
  expand becomes a directory of that name, mounted empty — the exact silent
  failure the `:?` form exists to prevent.

An unknown `credentialKey` and a row with no `ga4PropertyId` are both stored
per-property failures naming the property (`server/src/ga/client.js:26,116`),
never a crash that takes the other properties' pulls down with it, and never a
successful run of zeroes.

**Never commit a key, never inline one in code or compose, never paste one into
a task comment or a PR.** `.gitignore` already blocks `*-service-account.json`
and `.env`; `.env.example` is the committed one. If a key is ever exposed,
rotating it in the Google Cloud console is the fix — editing history is not.

## The rule that matters most: no zero for no data

A GA4 query that succeeds with **zero rows** means "no data for this date". It
is not a zero. Storing or rendering it as `0` makes every delta against it read
as a −100% drop, which is exactly the misreading this app exists to prevent.

So:

- `dailyMetrics` documents carry `hasData: boolean`. A no-data day is
  `hasData: false` with `sessions`/`totalUsers`/`newUsers` set to **`null`**,
  never `0` — see `server/src/ga/transform.js`.
- Every delta skips a `hasData: false` day rather than treating it as zero, and
  produces `pct: null` instead of a number — `server/src/lib/baselines.js`.
- `trailingAverage` divides by the days that *have* data, not by the window
  length. A 28-day window with 14 real days averages over 14; dividing by 28
  would halve the baseline and invent a rise.
- The UI renders `hasData: false` as *no data* — a **gap in the line**, not a
  point at zero (`web/src/components/SeriesChart.jsx`).
- A genuine `0` that GA4 reports for a day it *does* have data for is a real
  −100% and is shown as one. The distinction is the whole point.
- The rule has a mirror image, and breaking it is just as bad: a **baseline**
  that was a measured `0` is not missing data. Both give `pct: null` — there is
  no percentage from zero — so every comparison carries `baselinePresent`
  (`server/src/lib/baselines.js:73`) and the UI says *from 0* rather than *no
  data* (`web/src/api.js:64`). Without it a site recovering 0 → 50 sessions
  reads as "no data" and is never flagged.
- A no-data pull **never overwrites a day that already has figures**
  (`server/src/sync.js:50` writes `$setOnInsert` for `hasData: false`). GA4's
  default event-data retention is two months while `BACKFILL_DAYS` is 90, so
  re-running the backfill window legitimately returns no rows for the oldest
  ~30 days; a plain `$set` would erase the history this app exists to keep.
- A GA4 response at the row budget is a **failure**, not a short answer
  (`server/src/ga/client.js:74`). The breakdowns order by date ascending, so a
  truncated response loses its most recent dates, which would then store
  `hasData: true` with empty breakdowns — a silent lie in the wrong direction.
  "Absent means no data" is only true while the response is complete.
- A `syncRuns` document left at `status: "running"` by a restart mid-pull is
  neither a success nor a failure, and the UI says so rather than defaulting to
  a tick (`web/src/components/SyncStatus.jsx:18`).

The reference script this came from
(`sky-am-website/tools/analytics-report/report.js`) stated this rule in its
header comment at `report.js:31` but did not implement it — `report.js:246` is
`if (!row) return { sessions: 0, totalUsers: 0, newUsers: 0 }`. Do not port
that line's behaviour back in.

## Monitored sites are rows, not code

A monitored site is a document in `properties`:

```js
{ key, label, ga4PropertyId, siteUrl, consentGated, credentialKey, enabled, notes }
```

Adding Moruq or Denova is **a row plus Viewer on the GA4 property for the
account its `credentialKey` names** — no collector change, no API change, no
dashboard change. helioratech.net and vizzitmd.com went in exactly that way
(SKY-1245): two seed rows on `credentialKey: "secondary"`, and `web/` renders
four cards instead of two without a line changing. Nothing downstream of
`server/src/seed.js` mentions a site by name, and nothing should start to.

`seedProperties()` uses `$setOnInsert`, so a re-run never undoes a row someone
edited by hand (a disabled property, a corrected property id).

A row with no `credentialKey` is on `primary` — see the credentials section.

`consentGated: true` on sky.am is why its card carries a label: since the
SKY-796 cookie banner, GTM only loads after the visitor accepts, so its
sessions undercount real traffic **by design**. Without the label the gap reads
as a traffic drop.

## Collections

- **`properties`** — unique index on `key`.
- **`dailyMetrics`** — one document per property per date, **unique index on
  `(propertyKey, date)`**. Every write is an upsert on that key, so re-syncing
  a date corrects it instead of duplicating it. Dates are plain `'YYYY-MM-DD'`
  strings, never `Date` objects — that is the same shape GA4's `date` dimension
  returns, and it means no point in the stack has a timezone to get wrong.
- **`syncRuns`** — one document per property per pull. A failure is a stored
  record carrying **GA's own error text with the property named**, which is what
  the Sync status panel shows. A failure must never be only a container log
  line.

## The collector

- First run per property: backfills `BACKFILL_DAYS` (90). Subsequent boots
  re-pull only the trailing window, so a restart does not re-fetch 90 days.
- Daily at `COLLECTOR_CRON` in `COLLECTOR_TIMEZONE` (09:00 Asia/Yerevan — the
  hour the routine used). It re-fetches the last `REFETCH_DAYS` (3), not just
  yesterday, because **GA4 revises the last couple of days**.
- "Yesterday" is yesterday *in `COLLECTOR_TIMEZONE`*, via
  `todayInTimezone()` — not in the container's clock, which disagrees for
  several hours a day.
- One property failing never swallows another's data: each is attempted, each
  failure is stored, and a CLI run exits non-zero if any failed.

Queries send the GA4 **`date` dimension over the whole range**, so one response
covers every day asked for: a 90-day backfill is 4 requests per property, not
~360. It also means a date absent from the response is no-data *by
construction* rather than by inference.

## API

Read-only apart from `POST /api/sync`.

```
GET  /api/health
GET  /api/properties
GET  /api/properties/:key/metrics?from=&to=
GET  /api/overview?date=              # the day plus all three baselines
GET  /api/sync-runs
POST /api/sync { from, to, propertyKeys }   # 207 if some properties failed
```

Baselines, matching the routine: prior day, same weekday one week earlier, and
the trailing 28-day daily average (the 28 days **ending the day before** the
target, so it never includes the target itself). Movement past **±25%**
(`MOVEMENT_THRESHOLD`) is flagged.

## Tests

`cd server && npm test` (`node --test`, no test framework dependency). The
suite covers the parts that are pure by design: date arithmetic, the three
baselines, the no-data rule in both the transform and the comparison layer, and
the GA-response → document transform. Keep that logic free of Mongo and of the
GA client so it stays testable without credentials.

## Chart colours

Three series on **one** y-axis, from a validated three-slot categorical palette
(blue / orange / aqua), restepped for dark mode rather than flipped. Light-mode
aqua is below 3:1 against the surface, so the relief rule applies: every series
carries a direct label plus a legend, and the series is available as a table.
Never add a second y-axis.
