# One image for both the api and the collector — same code, different command,
# so the GA fetch and the baseline arithmetic exist in exactly one place.
FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev

COPY src ./src
COPY test ./test

ENV NODE_ENV=production

# Overridden per service in docker-compose.yml.
CMD ["node", "src/api.js"]
