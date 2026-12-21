# Architecture

Author: Mokshit Sharma

```mermaid
flowchart LR
    UI[frontend: Next.js] --> Routes[backend/src/routes]
    Routes --> Auth[middleware/workspaceAuth]
    Routes --> Ingest[services/ingestion]
    Routes --> Query[services/query]
    Ingest --> Queue[queues: optional BullMQ]
    Ingest --> Embed[services/embedding]
    Query --> Retrieval[services/retrieval]
    Query --> LLM[services/llm]
    Ingest --> Mongo[(MongoDB)]
    Retrieval --> Mongo
    Retrieval --> Chroma[(optional Chroma)]
    Ingest --> Storage[services/storage]
```

## Data flow

An upload is parsed, chunked and embedded. A question goes through retrieval and returns a grounded answer with citations, or a refusal. Without an LLM key, answers use the extractive fallback.

## Deployment shape

The backend and frontend are separate apps. `docker-compose.yml` supplies MongoDB, Redis and Chroma for local development.
