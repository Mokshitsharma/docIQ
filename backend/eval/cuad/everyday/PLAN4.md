# Plan: fall back to keyword search when the clause match is uncertain (final4)

Written and committed before the app was changed, and before any final4 question was written.

**Why.** Version 3 (final3) refused 43 of 100 answerable everyday questions and sent 12 of 60 questions about other topics to
clause search. Both come from trusting an uncertain clause match.

**Change.**

1. A question goes to clause search only if its match to a clause type is certain enough. Otherwise keyword search answers it.
2. The clause score alone never refuses. A refusal needs a second, independent sign that the documents have no answer.

**Targets (fixed), one contract searched at a time.** The target is met if the measured share meets it; intervals are reported.

| Measure | Target |
|---|---|
| Answerable questions wrongly refused | at most 15% |
| Questions about none of the 41 types wrongly sent to clause search | at most 10% |
| Right passage in the top 5 | at least 85% |
| Question about an absent clause refused | at least 75% |

"Sent to clause search" means that the clause model has any part in ranking the passages or in the refusal.

**Contracts.** The next 40 contracts of the same random order (seed 1234). The clause model has seen them as training data, so it is
trained again without them and without near-copies of them. 200 clause/contract pairs with a lawyers' label and 80 without, drawn as before.
Twice the earlier size, to make the intervals narrower.

**Questions.** 10 everyday wordings per clause type and 120 contract questions about none of the types, written by `qwen/qwen3.8-27b` after the app
is committed. It gets the clause type's name and official question, never a contract. Which wording a pair gets follows from the seed.
Nothing is edited or dropped; wordings that already exist in another question file are asked for again.

**Development data.** The 20 dev contracts, the training contracts (by cross-validation), and questions by other writers
(`openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `openai/gpt-oss-safeguard-20b`). final3 is used up, so its questions and contracts are now
development data too. No question by the final4 writer is used for training, only for choosing between versions. The final4 wording is
therefore new, but its writer is not.

final4 is scored once, and reported whether it passes or not.
