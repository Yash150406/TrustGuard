# The tag must match the playwright version in package.json.
FROM mcr.microsoft.com/playwright:v1.63.0-noble
WORKDIR /app
RUN npm install -g pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/checker/package.json apps/checker/
RUN pnpm install --frozen-lockfile --prod --filter checker
COPY apps/checker/src/check.ts apps/checker/src/server.ts apps/checker/src/
WORKDIR /app/apps/checker
ENV HOST=0.0.0.0
USER pwuser
CMD ["node", "src/server.ts"]
