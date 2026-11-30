FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --chown=node:node package*.json ./
USER node
RUN npm install --omit=dev --no-audit --no-fund
COPY --chown=node:node app.js ./
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public
EXPOSE 3333
CMD ["npm", "run", "client"]