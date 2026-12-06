# Technical requirements

Author: Mokshit Sharma

## Stack

Backend: Node.js, Express 4, Mongoose 8, BullMQ 5, ioredis 5, helmet 8, express-rate-limit 8, multer 2, mammoth, pdf-parse 1, prom-client 15, and the AWS S3 SDK. Frontend: Next.js 16.4.5 with React 18 and Tailwind.

## Modules (`backend/src/`)

| Path | Responsibility |
|---|---|
| `routes/` | Documents, query and workspaces |
| `middleware/` | Errors, metrics, rate limits, workspace auth |
| `models/` | `Chunk`, `Document`, `QueryLog`, `Usage`, `User`, `Workspace` |
| `queues/` | Ingestion queue and worker |
| `services/` | Cache, embedding, ingestion, LLM, query, retrieval, risk, storage |
| `utils/` | Logger, PII, request context, tokens |
| `config/` | Database, Redis, seed and settings |

## Environment variables (names only)

`PORT`, `NODE_ENV`, `CORS_ORIGIN`, `MONGO_URI`, `USE_QUEUE`, `REDIS_URL`, `SEED_DEMO`, `VECTOR_STORE`, `CHROMA_URL`, `CHROMA_COLLECTION`, `LLM_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`, `EMBEDDING_PROVIDER`, `GEMINI_EMBEDDING_MODEL`, `EMBEDDING_DIM`, `DEFAULT_CHUNK_SIZE`, `DEFAULT_CHUNK_OVERLAP`, `DEFAULT_TOP_K`, `DEFAULT_RETRIEVAL_STRATEGY`, `DEFAULT_CONFIDENCE_THRESHOLD`, `DEFAULT_MIN_QUERY_COVERAGE`. See `backend/.env.example` for the full list.

## Performance notes

The committed evaluation includes p95 latency values; see DATA-AND-MODELS.md.
