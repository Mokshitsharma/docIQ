# Data and models

Author: Mokshit Sharma

## Data

The evaluation uses public documents, a hand-written question set of 71 questions, and a synthetic set. The files are in `backend/eval/`.

## Retrieval

BM25, vector and hybrid options. The default `local` embedder is a hashed bag-of-words, so it is lexical. `minilm` provides the semantic comparison. Answers use an extractive fallback unless an LLM key is configured.

## Reproduced results

`npm run eval:check` passed on 2026-11-06, so the results in `backend/eval/results/public-docs-qa.json` were reproduced. Examples on the hand-written test split:

| Run | hit@5 | Answer accuracy | Refusal accuracy | Citation accuracy |
|---|---|---|---|---|
| bm25 | 98.3 | 63.8 | 76.9 | 92.2 |
| hybrid:minilm | 96.5 | 65.5 | 69.2 | 92.2 |

## Limitations

- No LLM was evaluated.
- The hand-written set is small and has one author.
- Answer scoring is lenient and can both over- and under-count.
- PDF text is attributed to page 1.
