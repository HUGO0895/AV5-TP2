# cinebridge-governanca: lê métricas do Prometheus, aplica regras e altera o comportamento do sistema.
# Contexto de build = esta pasta:  docker build -t cinebridge/governanca .
ARG NODE_VERSION=18

# ---------- Estágio 1: compila o TypeScript ----------
FROM node:${NODE_VERSION}-alpine AS build
WORKDIR /usr/src/app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---------- Estágio 2: imagem final, só com o necessário para executar ----------
FROM node:${NODE_VERSION}-alpine
ENV NODE_ENV=production \
    PORT=3004
WORKDIR /usr/src/app

# curl é usado pelo healthcheck do docker-compose
RUN apk add --no-cache curl

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /usr/src/app/dist ./dist

# Roda como root DE PROPÓSITO: precisa ler/escrever o socket do Docker (/var/run/docker.sock) para subir e remover réplicas.
# Por isso o docker.sock só é montado neste container e a porta é publicada apenas em 127.0.0.1 (veja o README).
EXPOSE 3004
CMD ["node", "dist/main.js"]
