# docIQ eval report — 20261223-080913-eval

git da8eacb (dirty) · node v24.19.0 · llm=extractive · seed 1234 · `cd backend && npm run eval`

Values in %, 95% bootstrap CI (10,000 resamples). Answer metrics include the app refusal gates (confidence 0.15, query coverage 0.30). The `test` split has been used to compare retrieval modes, so read it as a development set, not as proof on unseen questions.

## Hand-written questions, used as a development set (71 q: 58 answerable, 13 unanswerable)

| Run | hit@5 | MRR@5 (×100) | Answer acc. | Refusal acc. | Overall acc. | Citation acc. | Faithfulness | p50 ms | p95 ms |
|---|---|---|---|---|---|---|---|---|---|
| bm25 | 98.3 [94.8–100.0] | 87.9 [81.5–94.0] | 72.4 [60.3–82.8] | 76.9 [53.8–100.0] | 73.2 [63.4–83.1] | 96.1 [90.2–100.0] | 100.0 [100.0–100.0] | 12.9 [12.2–13.5] | 22.3 [18.1–31.8] |
| vector:local | 86.2 [77.6–94.8] | 67.2 [57.0–77.2] | 65.5 [53.4–77.6] | 69.2 [46.2–92.3] | 66.2 [54.9–77.5] | 88.2 [78.4–96.1] | 100.0 [100.0–100.0] | 18.5 [15.8–19.8] | 53.8 [33.1–104.8] |
| hybrid:local | 93.1 [86.2–98.3] | 82.6 [74.3–90.4] | 69.0 [56.9–81.0] | 76.9 [53.8–100.0] | 70.4 [59.2–80.3] | 92.2 [84.3–98.0] | 100.0 [100.0–100.0] | 26.4 [23.6–28.1] | 53.8 [38.4–58.7] |
| hybrid-rrf:local | 94.8 [87.9–100.0] | 77.0 [68.5–85.2] | 67.2 [55.2–79.3] | 76.9 [53.8–100.0] | 69.0 [57.8–78.9] | 92.2 [84.3–98.0] | 100.0 [100.0–100.0] | 13.7 [12.8–18.4] | 57.7 [41.2–74.3] |
| vector:minilm | 93.1 [86.2–98.3] | 67.4 [57.9–76.8] | 69.0 [56.9–81.0] | 69.2 [46.2–92.3] | 69.0 [57.8–78.9] | 93.9 [85.7–100.0] | 100.0 [100.0–100.0] | 57.2 [48.6–63.1] | 97.6 [91.3–120.3] |
| hybrid:minilm | 96.5 [91.4–100.0] | 84.3 [76.8–91.1] | 70.7 [58.6–82.8] | 69.2 [46.2–92.3] | 70.4 [59.2–80.3] | 92.2 [84.3–98.0] | 100.0 [100.0–100.0] | 35.4 [33.4–39.4] | 61.2 [51.6–73.3] |
| hybrid-rrf:minilm | 96.5 [91.4–100.0] | 80.8 [72.8–88.4] | 67.2 [55.2–79.3] | 76.9 [53.8–100.0] | 69.0 [57.8–80.3] | 94.0 [86.0–100.0] | 100.0 [100.0–100.0] | 31.5 [29.8–35.3] | 55.2 [43.8–62.6] |

Error taxonomy (test):

| Run | correct | retrieval_miss | wrong_refusal | wrong_answer_despite_correct_retrieval | generation_error |
|---|---|---|---|---|---|
| bm25 | 52 | 1 | 7 | 8 | 3 |
| vector:local | 47 | 8 | 5 | 7 | 4 |
| hybrid:local | 50 | 4 | 6 | 8 | 3 |
| hybrid-rrf:local | 49 | 3 | 7 | 9 | 3 |
| vector:minilm | 49 | 3 | 7 | 8 | 4 |
| hybrid:minilm | 50 | 2 | 7 | 8 | 4 |
| hybrid-rrf:minilm | 49 | 2 | 7 | 10 | 3 |

## SYNTHETIC test split (template-generated, answerable only)

| Run | hit@5 | MRR@5 (×100) | Answer acc. | Citation acc. | Faithfulness | p50 ms | p95 ms |
|---|---|---|---|---|---|---|---|
| bm25 | 98.0 [96.3–99.3] | 90.6 [87.9–93.2] | 63.3 [57.7–68.7] | 94.1 [90.7–97.1] | 100.0 [100.0–100.0] | 12.7 [12.3–13.1] | 23.4 [21.7–25.7] |
| vector:local | 58.0 [52.3–63.3] | 38.9 [34.2–43.5] | 46.0 [40.3–51.7] | 86.8 [81.1–91.8] | 100.0 [100.0–100.0] | 11.2 [10.9–11.7] | 32.4 [25.6–40.9] |
| hybrid:local | 80.7 [76.0–85.0] | 72.7 [68.0–77.2] | 55.3 [49.7–61.0] | 92.7 [88.8–96.1] | 100.0 [100.0–100.0] | 21.6 [20.6–22.9] | 38.6 [35.6–43.0] |
| hybrid-rrf:local | 86.0 [82.0–89.7] | 66.1 [61.7–70.5] | 58.3 [52.7–64.0] | 91.1 [87.0–94.8] | 100.0 [100.0–100.0] | 13.8 [13.0–14.4] | 32.4 [25.2–37.4] |
| vector:minilm | 59.7 [54.3–65.0] | 39.1 [34.6–43.8] | 44.0 [38.3–49.7] | 89.8 [84.4–94.6] | 100.0 [100.0–100.0] | 58.0 [54.4–63.6] | 149.1 [144.1–170.9] |
| hybrid:minilm | 81.7 [77.3–86.0] | 75.9 [71.4–80.3] | 55.3 [49.7–61.0] | 88.5 [83.8–92.7] | 100.0 [100.0–100.0] | 79.4 [75.6–82.8] | 157.3 [145.9–163.6] |
| hybrid-rrf:minilm | 87.3 [83.7–91.0] | 66.2 [61.8–70.7] | 60.0 [54.3–65.3] | 91.8 [87.8–95.4] | 100.0 [100.0–100.0] | 63.9 [59.8–68.6] | 135.5 [128.3–150.6] |

Error taxonomy (syn-test):

| Run | correct | retrieval_miss | wrong_refusal | wrong_answer_despite_correct_retrieval | generation_error |
|---|---|---|---|---|---|
| bm25 | 190 | 6 | 92 | 12 | 0 |
| vector:local | 138 | 124 | 34 | 4 | 0 |
| hybrid:local | 166 | 56 | 71 | 7 | 0 |
| hybrid-rrf:local | 175 | 40 | 75 | 10 | 0 |
| vector:minilm | 132 | 120 | 46 | 2 | 0 |
| hybrid:minilm | 166 | 55 | 68 | 11 | 0 |
| hybrid-rrf:minilm | 180 | 36 | 75 | 9 | 0 |

## Paired comparisons (a − b)

| Split | a − b | Metric | n | Δ pts [95% CI] | McNemar b10/b01 | exact p |
|---|---|---|---|---|---|---|
| test | hybrid:local − vector:local | hit@5 | 58 | 6.9 [0.0, 15.5] | 5/1 | 0.21875 |
| test | hybrid:local − vector:local | overall_accuracy | 71 | 4.2 [-2.8, 11.3] | 5/2 | 0.453125 |
| test | hybrid:local − bm25 | hit@5 | 58 | -5.2 [-12.1, 0.0] | 0/3 | 0.25 |
| test | hybrid:local − bm25 | overall_accuracy | 71 | -2.8 [-9.9, 4.2] | 2/4 | 0.6875 |
| test | bm25 − vector:local | hit@5 | 58 | 12.1 [5.2, 20.7] | 7/0 | 0.015625 |
| test | bm25 − vector:local | overall_accuracy | 71 | 7.0 [-1.4, 15.5] | 7/2 | 0.179688 |
| test | hybrid-rrf:local − bm25 | hit@5 | 58 | -3.5 [-8.6, 0.0] | 0/2 | 0.5 |
| test | hybrid-rrf:local − bm25 | overall_accuracy | 71 | -4.2 [-9.9, 0.0] | 0/3 | 0.25 |
| test | hybrid-rrf:local − vector:local | hit@5 | 58 | 8.6 [1.7, 15.5] | 5/0 | 0.0625 |
| test | hybrid-rrf:local − vector:local | overall_accuracy | 71 | 2.8 [-4.2, 9.9] | 4/2 | 0.6875 |
| test | hybrid:minilm − vector:minilm | hit@5 | 58 | 3.5 [-3.5, 10.3] | 3/1 | 0.625 |
| test | hybrid:minilm − vector:minilm | overall_accuracy | 71 | 1.4 [-5.6, 8.5] | 4/3 | 1 |
| test | hybrid:minilm − bm25 | hit@5 | 58 | -1.7 [-6.9, 3.5] | 1/2 | 1 |
| test | hybrid:minilm − bm25 | overall_accuracy | 71 | -2.8 [-9.9, 4.2] | 2/4 | 0.6875 |
| test | vector:minilm − vector:local | hit@5 | 58 | 6.9 [-1.7, 17.2] | 6/2 | 0.289062 |
| test | vector:minilm − vector:local | overall_accuracy | 71 | 2.8 [-7.0, 12.7] | 7/5 | 0.774414 |
| syn-test | hybrid:local − vector:local | hit@5 | 300 | 22.7 [17.7, 27.7] | 70/2 | 0 |
| syn-test | hybrid:local − vector:local | answer_accuracy | 300 | 9.3 [3.7, 15.0] | 52/24 | 0.001762 |
| syn-test | hybrid:local − bm25 | hit@5 | 300 | -17.3 [-22.0, -13.0] | 1/53 | 0 |
| syn-test | hybrid:local − bm25 | answer_accuracy | 300 | -8.0 [-13.3, -2.7] | 23/47 | 0.005583 |
| syn-test | bm25 − vector:local | hit@5 | 300 | 40.0 [34.3, 46.0] | 122/2 | 0 |
| syn-test | bm25 − vector:local | answer_accuracy | 300 | 17.3 [10.3, 24.3] | 87/35 | 0.000003 |
| syn-test | hybrid-rrf:local − bm25 | hit@5 | 300 | -12.0 [-16.0, -8.3] | 1/37 | 0 |
| syn-test | hybrid-rrf:local − bm25 | answer_accuracy | 300 | -5.0 [-10.0, 0.0] | 23/38 | 0.072177 |
| syn-test | hybrid-rrf:local − vector:local | hit@5 | 300 | 28.0 [23.0, 33.0] | 85/1 | 0 |
| syn-test | hybrid-rrf:local − vector:local | answer_accuracy | 300 | 12.3 [6.3, 18.3] | 62/25 | 0.000091 |
| syn-test | hybrid:minilm − vector:minilm | hit@5 | 300 | 22.0 [17.0, 27.0] | 70/4 | 0 |
| syn-test | hybrid:minilm − vector:minilm | answer_accuracy | 300 | 11.3 [5.7, 17.0] | 55/21 | 0.000121 |
| syn-test | hybrid:minilm − bm25 | hit@5 | 300 | -16.3 [-20.7, -12.3] | 1/50 | 0 |
| syn-test | hybrid:minilm − bm25 | answer_accuracy | 300 | -8.0 [-13.0, -2.7] | 20/44 | 0.00369 |
| syn-test | vector:minilm − vector:local | hit@5 | 300 | 1.7 [-5.0, 8.7] | 59/54 | 0.706882 |
| syn-test | vector:minilm − vector:local | answer_accuracy | 300 | -2.0 [-8.3, 4.3] | 45/51 | 0.610068 |

## Power analysis

hybrid:local vs vector:local, hit@5 (paired, exact McNemar), alpha=0.05 two-sided, power=0.80. Target difference 5 points. Discordance rate on dev splits: 0.243.
Required n = **761** paired answerable questions. Achieved: hand-written test **58** (NOT reached), synthetic test **300** (NOT reached).
Detectable difference at achieved n (80% power): hand-written 17.8 pts, synthetic 7.9 pts.

## Cost per query

Actual: $0 (extractive provider, no LLM call). Estimated cost per 1,000 queries if the same prompts went to an LLM (list prices in src/services/query/usage.js, tokens ≈ chars/4, completion length = extractive answer length):

| Split/run | groq | gemini | openai |
|---|---|---|---|
| test/vector:local | $0.163 [0.142–0.182] | $0.267 [0.232–0.298] | $0.533 [0.463–0.597] |
| test/hybrid:local | $0.161 [0.139–0.181] | $0.261 [0.225–0.294] | $0.522 [0.450–0.587] |

## Regression gate (eval/thresholds.json)

| Metric | Floor | Value | Pass |
|---|---|---|---|
| test/vector:local/hit@5 | 0.8621 | 0.8621 | yes |
| test/hybrid:local/hit@5 | 0.931 | 0.931 | yes |
| test/bm25/hit@5 | 0.9828 | 0.9828 | yes |
| test/bm25/refusal_accuracy | 0.7692 | 0.7692 | yes |
| test/hybrid-rrf:local/hit@5 | 0.9482 | 0.9483 | yes |
| test/vector:local/refusal_accuracy | 0.6923 | 0.6923 | yes |
| test/hybrid:local/refusal_accuracy | 0.7692 | 0.7692 | yes |
| syn-test/vector:local/hit@5 | 0.58 | 0.58 | yes |
| syn-test/hybrid:local/hit@5 | 0.8067 | 0.8067 | yes |

## Definitions

- hit@k / MRR@5: answerable questions; a chunk is relevant if it is from the gold document and contains a verbatim evidence span.
- Citation accuracy: answered answerable questions where at least one cited chunk is relevant. Citation precision: relevant cited / cited.
- Faithfulness: share of answer sentences with ≥80% of content tokens present in the cited chunks (lexical proxy, no LLM judge; near 1 by construction for the extractive provider).
- Error taxonomy: retrieval_miss (no relevant chunk in top 5), wrong_refusal (relevant chunk retrieved but refused), wrong_answer_despite_correct_retrieval (relevant chunk retrieved, answered, gold string absent), generation_error (answered an unanswerable question).
- Latency: in-process retrieve + answer time per question in the eval harness (no network, no MongoDB); API latency is in the load-test results.

## Not produced

- LLM-generated answer accuracy (gemini/groq/openai): not run — no API key configured; answers come from the extractive (no-LLM) provider
