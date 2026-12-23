# API

Author: Mokshit Sharma

From the README's API table and `backend/src`. Workspace auth uses the `x-workspace-key` header.

| Method | Path | Purpose |
|---|---|---|
| GET | `/health`, `/livez`, `/readyz` | Health checks |
| GET | `/metrics` | Prometheus metrics, no auth |
| POST | `/api/workspaces` | Create a workspace |
| GET | `/api/workspaces/:id` | Get a workspace and settings |
| PATCH | `/api/workspaces/:id/settings` | Update settings |
| GET | `/api/workspaces/:id/history` | Query log |
| POST | `/api/documents/upload` | Multipart upload and ingestion |
| GET | `/api/documents/:id/status` | Ingestion status |
| GET | `/api/documents/:id/risks` | Clause summary |
| POST | `/api/query` | Question to answer, citations and `citationCheck` |
| POST | `/api/query/stream` | Same as Server-Sent Events: `retrieved`, `token` (provisional text), `done` (checked result) or `error` |

`routes/documents.js`, `routes/query.js` and `routes/workspaces.js` define further routes. A complete table: TBD – needs owner input. `api-examples.http` has request examples.
