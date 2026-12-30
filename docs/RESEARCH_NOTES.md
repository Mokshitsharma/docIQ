# docIQ: research notes

Detailed results, scope and next steps. The overview is in the [README](../README.md).

## Limitations

- **No LLM was evaluated.** No Gemini/Groq/OpenAI key is configured, so every answer number above is for
  the extractive fallback. With `GROQ_API_KEY` in `backend/.env`, `npm run eval:llm` asks the 71 questions
  once each, paced for a 6,000 tokens-per-minute limit, stops on a quota error and continues on the next run.
  Those numbers have not been produced.
- **The injection filter misses most attacks.** Rules plus a small classifier catch 25 of the 60 attacks
  (42%) in the test split of the public
  [`deepset/prompt-injections`](https://huggingface.co/datasets/deepset/prompt-injections) set, scored once; the rules
  alone catch 6. They wrongly flag 39 of 12,652 normal document sentences (0.3%), but 18 of 1,261
  (1.4%) in the four held-out documents, and 6 of 60 normal sentences written to look like instructions.
  A flagged sentence is removed before the model sees it. `INJECTION_MODEL=false` uses the rules alone
  ([result](../backend/eval/results/injection-model-test.json)).
- **Short documents and the refusal gate.** The 0.30 coverage threshold weighs words over the retrieved chunks.
  With only one or two chunks, it can refuse a question the text answers.
- **New documents are harder.** On 42 questions about four documents never used in development (written by an AI
  model, committed before the only run), BM25 put the right passage in the top 5 for 27 of 31 answerable questions
  (87%, 95% CI 70-96%), against 98.3% above. The no-LLM answers were right for 6 of 31, and 9 of 11 unanswerable
  questions were refused (`npm run eval:heldout`, [result](../backend/eval/results/heldout-qa.json)).
- **Small, single-author dataset.** 71 questions, written by the developer, with evidence spans chosen
  from the documents. The CIs are wide (e.g. refusal accuracy rests on 13 questions), and the
  questions may lean towards the vocabulary of the source text, which favours lexical retrieval.
- **Lenient answer scoring.** A substring match on a short gold string can count an answer as correct
  when it quotes the right figure from the wrong sentence. It can also count a correct paraphrase as wrong.
- **The default `local` embedder is lexical** (hashed bag-of-words). "Vector" with `local` is not a
  semantic baseline; the `minilm` rows are the semantic comparison.
- **Little tuning, and a small dev split.** The hybrid weights (0.7/0.3), the 0.15 confidence threshold
  and the chunk size are app defaults that were never tuned. The only tuned value is the 0.30 coverage
  threshold. It was chosen on a 24-question dev split from the same 5 documents and the same author, so
  it may not transfer to other corpora. Its dev accuracy (mean 0.875) is higher than on the test set.
  0.30, 0.35 and 0.40 tied on dev, and the lowest was taken.
- **Tested against local stand-ins only:** Gemini answers and embeddings, Chroma and the OpenAI-compatible streaming
  client. The BullMQ queue and its worker are tested against a real Redis server in CI (`test/queue.test.js`). The eval uses text
  snapshots, so it does not measure page numbers of citations. `verify:e2e` uses an in-memory MongoDB
  (`mongodb-memory-server`); this machine has no local MongoDB or Docker.
