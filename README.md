# GA Monitoring

A dashboard for the daily GA4 numbers of every monitored site: sessions, total
users and new users per day per project, each compared against three baselines,
with top landing pages, sources and events per day.

Adding a site is a row in Mongo, not a code change.

## Run it

```sh
cp .env.example .env
# point GA_SERVICE_ACCOUNT_HOST_PATH and GA_SERVICE_ACCOUNT_SECONDARY_HOST_PATH
# at your two GA4 service-account JSONs
docker compose up -d --build
open http://localhost:8099
```

`.env` must exist before *any* compose command, including `docker compose ps`:
**both** key mounts use the `${...:?...}` form, so a missing path fails loudly
rather than mounting nothing and looking like a GA auth bug. If a key file does
not exist yet, an empty placeholder satisfies compose and the auth failure then
shows up in the Sync status panel, where it belongs.

Two details in the compose setup that are deliberate and should not be tidied
away:

- **No top-level `name:`.** It needs Compose v2.3.3+ and the machine this runs
  on has v2.1.1, which rejects the whole file. The directory name already
  gives the project its name and the `ga-monitoring_mongo-data` volume.
- **`COLLECTOR_CRON` is quoted in `.env`.** Compose's `.env` parser cannot read
  an unquoted value containing `*`.

## Two service accounts

The monitored properties are split across two Google accounts, so the key is
not a global: each `properties` row names the one it needs in `credentialKey`
(`primary` or `secondary`; a row without the field is on `primary`). Both keys
are mounted read-only into **both** `collector` and `api` — `POST /api/sync`
reaches GA4 itself, so without them that endpoint fails on every call. `api`
is not published to the host.

A property whose key file is missing, whose `credentialKey` is unknown, or
which has no `ga4PropertyId` yet is a **stored, visible failure** naming the
property — never a successful run, and never a day of zeroes. The full rule is
in [`CLAUDE.md`](./CLAUDE.md).

The collector backfills the trailing 90 days per property on first boot, then
pulls daily at 09:00 Asia/Yerevan. Watch it with:

```sh
docker compose logs -f collector
```

## What it does with missing data

A GA4 query that succeeds with zero rows means *no data for that date* — it is
stored as `hasData: false`, rendered as "no data", and skipped by every delta.
It is never a `0`, because a `0` reads as a −100% drop. See `CLAUDE.md`.

## Layout

```
server/   Express api + the GA4 collector (one image, two commands)
web/      React 19 + Vite dashboard, served by nginx
```

```sh
cd server && npm test        # node --test, no framework
```

Architecture, the credential rule, the data model and the collector's
semantics are in [`CLAUDE.md`](./CLAUDE.md).
