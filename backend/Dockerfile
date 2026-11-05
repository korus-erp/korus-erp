# Contexto: docker build -f backend/Dockerfile backend
# O Prisma precisa detectar OpenSSL no build, nas migrations e no runtime.
FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

# O builder gera o Prisma Client e compila o NestJS.
FROM base AS builder
WORKDIR /app/backend
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && test -f dist/main.js

# Instalação de produção; o npm também inclui peers necessários de dependências.
FROM base AS runtime-deps
WORKDIR /app/backend
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM base AS runtime
ENV NODE_ENV=production PORT=3333
WORKDIR /app/backend
COPY --from=runtime-deps --chown=node:node /app/backend/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/backend/dist ./dist
COPY --chown=node:node package.json ./package.json
USER node
EXPOSE 3333
CMD ["node", "dist/main.js"]

# Usado somente para a operação: prisma migrate deploy.
FROM builder AS migrator
ENV NODE_ENV=production
CMD ["npm", "run", "prisma:migrate:deploy"]
