# Alkébulan — image de production : le jeu est un site statique servi par Nginx.
# Les comptes et la présence passent par le service « server » (docker-compose.yml).

# --- Étape 1 : build ---
FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable

# Manifestes d'abord (cache Docker des dépendances) : tous les paquets du workspace,
# sinon l'installation verrouillée par le lockfile échoue.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
# Correctifs de dépendances (pnpm patch) : appliqués pendant l'installation.
COPY patches patches
COPY packages/engine/package.json packages/engine/
COPY packages/protocol/package.json packages/protocol/
COPY apps/game/package.json apps/game/
COPY apps/site/package.json apps/site/
COPY apps/server/package.json apps/server/
COPY tools/asset-pipeline/package.json tools/asset-pipeline/
COPY tools/cli/package.json tools/cli/

# Le jeu (moteur, Phaser, Vite) et la landing (sharp, polices).
RUN pnpm install --frozen-lockfile --filter "@antiqua/game..." --filter "@antiqua/site..."

COPY packages/engine packages/engine
COPY packages/protocol packages/protocol
COPY apps/game apps/game
COPY apps/site apps/site
RUN pnpm --filter @antiqua/game build && pnpm --filter @antiqua/site build

# --- Étape 2 : service statique ---
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/game/dist /usr/share/nginx/html
# Landing sur / (index.html + landing/) ; le jeu garde portail.html et jeu.html.
COPY --from=build /app/apps/site/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
