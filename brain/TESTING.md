# Testing

Author: Mokshit Sharma

## Layout

`backend/test/`: API, chunker (including property tests), evaluation dataset, injection, isolation, parser, rate limit, regression, rehydrate, retrieval, vector store and workspace auth tests.

## Run

```bash
cd backend
npm test
```

## Results (2026-11-06)

- Backend: 63 passed, 0 failed, 0 skipped.
- `npm run eval:check`: passed; results match the committed JSON.
- Frontend: no test script. Build: not run in the final pass. It passed in an earlier run the same day, before these changes.

## Gaps

The README says Chroma, the BullMQ queue, Gemini embeddings and the LLM providers are not exercised by any test or evaluation. `verify:e2e` was not run in this review.
