FROM node:22-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY --chown=node:node src ./src
COPY --chown=node:node public ./public

RUN mkdir -p /app/data && chown -R node:node /app/data

USER node

ENV DB_PATH=/app/data/medikan.db
ENV PORT=8787
VOLUME ["/app/data"]

EXPOSE 8787

CMD ["node", "src/server.js"]
