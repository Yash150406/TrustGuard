FROM node:24-alpine
WORKDIR /app
COPY apps/proxy/package.json ./
COPY apps/proxy/src/proxy.ts apps/proxy/src/server.ts ./src/
ENV HOST=0.0.0.0
USER node
CMD ["node", "src/server.ts"]
