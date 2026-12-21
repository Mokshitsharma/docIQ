# docIQ API container image (Render, Google Cloud Run or Hugging Face Spaces).
# Build context is backend/ (see render.yaml).
#
# Demo mode (default): no MONGO_URI → an in-memory MongoDB with the "Demo — Sample MSA"
# workspace seeded on every start. Set a MONGO_URI secret (e.g. MongoDB Atlas M0) to keep data.
# Debian (not Alpine) because the in-memory MongoDB binary needs glibc.
FROM node:20-slim

WORKDIR /app
ENV MONGOMS_DOWNLOAD_DIR=/app/.cache/mongodb-binaries

COPY package.json package-lock.json* ./
# Dev dependencies are kept: mongodb-memory-server powers the demo mode.
RUN npm ci

COPY . .
# Prefetch the in-memory MongoDB binary for demo mode (only used when MONGO_URI is unset).
# Best effort: the build must not fail here (Render's builder failed on it), because a deploy
# with MONGO_URI (MongoDB Atlas) never starts it.
RUN (node -e "import('mongodb-memory-server').then(async (m) => { const s = await m.MongoMemoryServer.create(); await s.stop(); })" \
      || echo "mongodb-memory-server prefetch skipped: set MONGO_URI") \
    && mkdir -p uploads && chown -R node /app

ENV NODE_ENV=production PORT=7860 USE_QUEUE=false VECTOR_STORE=memory \
    EMBEDDING_PROVIDER=local LLM_PROVIDER=extractive SEED_DEMO=true \
    UPLOAD_MAX_BYTES=5242880 UPLOAD_MAX_PDF_PAGES=100 UPLOAD_PARSE_MAX_HEAP_MB=192 \
    QUOTA_MAX_DOCS=20 QUOTA_MAX_QUERIES_PER_DAY=300 \
    TRUST_PROXY=1 RATE_LIMIT_WORKSPACE_CREATE=5 QUOTA_MAX_WORKSPACES_PER_DAY=50 \
    LLM_DAILY_BUDGET_USD=0.1 LLM_GLOBAL_DAILY_BUDGET_USD=0.5
# The node image's "node" user is uid 1000, which Spaces expect.
USER node
EXPOSE 7860
CMD ["sh", "-c", "if [ -n \"$MONGO_URI\" ]; then node src/index.js; else node scripts/dev-with-memory-db.js; fi"]
