FROM node:24-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/db packages/db
COPY apps/worker apps/worker
RUN pnpm install --frozen-lockfile --prod --filter worker... && pnpm --filter worker build

# One bundled file, no packages.
FROM node:24-alpine
COPY --from=build /app/apps/worker/dist/worker.js /app/worker.mjs
USER node
CMD ["node", "/app/worker.mjs"]
