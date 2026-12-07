# GA Monitoring

A dashboard for the daily GA4 numbers for sky.am and sky-dental.am: sessions,
total users and new users per day per project, each compared against three
baselines, with top landing pages, sources and events per day.

Adding a site is a row in Mongo, not a code change.

## Run it

```sh
cp .env.example .env
# point GA_SERVICE_ACCOUNT_HOST_PATH at your GA4 service-account JSON
docker compose up -d --build
open http://localhost:8099
```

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
