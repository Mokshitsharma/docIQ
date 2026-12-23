# Data and models

Author: Mokshit Sharma

## Data

The evaluation uses public documents, a hand-written question set of 71 questions, and a synthetic set. The files are in `backend/eval/`.

## Retrieval

Four modes: `bm25` (default for new workspaces), `hybrid-rrf`, `hybrid` and `vector`. The default `local` embedder is a hashed bag-of-words, so it is lexical. `minilm` provides the semantic comparison. Answers use an extractive fallback unless an LLM key is configured.

## Reproduced results

Re-run on 2026-12-23 (`npm run eval`). The hand-written questions have been used to compare retrieval modes, so they are a development set, not proof on unseen questions. Examples:

| Run | hit@5 | Answer accuracy | Refusal accuracy | Citation accuracy |
|---|---|---|---|---|
| bm25 | 98.3 | 63.8 | 76.9 | 92.2 |
| hybrid:minilm | 96.5 | 65.5 | 69.2 | 92.2 |

## Limitations

- No LLM was evaluated.
- The hand-written set is small and has one author.
- Answer scoring is lenient and can both over- and under-count.
