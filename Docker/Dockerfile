FROM node:22-bookworm-slim
ENV NODE_ENV=production

WORKDIR /app
RUN chown node:node /app

COPY --chown=node:node package*.json ./
USER node
RUN npm install --omit=dev --no-audit --no-fund

COPY --chown=node:node app.js ./
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public

USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/venv \
    && chown -R node:node /opt/venv

COPY --chown=node:node relatorio-ciber/requirements.txt ./relatorio-ciber/requirements.txt
USER node
RUN /opt/venv/bin/pip install --no-cache-dir -r relatorio-ciber/requirements.txt
COPY --chown=node:node relatorio-ciber/relatorio_ciber.py ./relatorio-ciber/relatorio_ciber.py

EXPOSE 8080 5000
CMD ["sh", "-c", "/opt/venv/bin/python relatorio-ciber/relatorio_ciber.py & exec node app.js"]