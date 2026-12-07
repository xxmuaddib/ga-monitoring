# One image for both the api and the collector — same code, different command,
# so the GA fetch and the baseline arithmetic exist in exactly one place.
FROM node:22-alpine

WORKDIR /app

# npm ci, not npm install: the lockfile is committed, so the image should be
# built from it exactly rather than re-resolved at build time.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Tests are not shipped: they run with `cd server && npm test` on a checkout,
# and the image is the production artifact.
COPY src ./src

ENV NODE_ENV=production

# Overridden per service in docker-compose.yml.
CMD ["node", "src/api.js"]
