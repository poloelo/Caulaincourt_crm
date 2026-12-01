# Image Debian slim (et non Alpine) : better-sqlite3 y trouve un binaire
# précompilé et n'a pas besoin d'une chaîne de compilation C++.
FROM node:22-bookworm-slim

ENV NODE_ENV=production
ENV TZ=Europe/Paris
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY data ./data

# La base vit dans un volume : /app/data contient le CSV/JSON de seed, la base
# SQLite est écrite ailleurs pour ne pas être masquée par le montage.
ENV DB_FILE=/app/base/caulaincourt.sqlite
ENV SAUVEGARDE_DOSSIER=/app/sauvegardes
RUN mkdir -p /app/base /app/sauvegardes && chown -R node:node /app/base /app/sauvegardes

USER node
EXPOSE 4000

# Les migrations sont jouées au démarrage par src/index.js.
CMD ["node", "src/index.js"]
