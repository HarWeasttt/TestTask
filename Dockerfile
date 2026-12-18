FROM node:24-bookworm AS builder

RUN make --version && openssl version
WORKDIR /home/node/app
RUN chown node:node /home/node/app
USER node

COPY --chown=node:node package.json package-lock.json prisma.config.ts ./
COPY --chown=node:node prisma/schema.prisma ./prisma/
RUN npm ci

COPY --chown=node:node . .
RUN npm run build

FROM builder AS migrate
CMD ["./node_modules/.bin/prisma", "migrate", "deploy"]

FROM builder AS production-deps
RUN npm prune --omit=dev --ignore-scripts --offline

FROM node:24-bookworm AS runtime
WORKDIR /home/node/app
ENV NODE_ENV=production
COPY --from=builder /home/node/app/package.json ./
COPY --from=builder /home/node/app/dist ./dist
COPY --from=production-deps /home/node/app/node_modules ./node_modules
USER node
CMD ["node", "dist/main"]
