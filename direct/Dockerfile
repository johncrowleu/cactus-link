FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build:check && mkdir -p /data && chown node:node /data
ENV NODE_ENV=production
USER node
EXPOSE 8791
CMD ["node","tools/direct-server.mjs"]
