FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json tsconfig.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/game-server/package.json packages/game-server/
COPY packages/text-client/package.json packages/text-client/
COPY packages/lobby-server/package.json packages/lobby-server/
COPY packages/sim/package.json packages/sim/

RUN npm ci

COPY packages ./packages
COPY data ./data
COPY bin ./bin
COPY CHANGELOG.md ./
COPY docs/coe-rules.md ./docs/coe-rules.md
COPY docs/requests ./docs/requests

RUN npm run build

# The server runs as the node user (uid 1000) and writes its browser bundles
# into packages/lobby-server/public as it starts. Root can't write there where
# containers run without capabilities (QA Runner), hence USER below.
RUN chown -R node:node /app

ENV HOME=/data
RUN mkdir -p /data && chmod 777 /data

ENV LOBBY_PORT=8080
ENV GAME_PORT_BASE=4000

EXPOSE 8080
EXPOSE 4000-4050

USER node

CMD ["npm", "run", "start", "-w", "@meccg/lobby-server"]
