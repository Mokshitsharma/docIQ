# Plan: everyday wording on new contracts (final3)

Written and committed before any final3 question was written and before anything was scored on final3.

**Why.** The earlier tests used CUAD's official question wording. People do not ask like that. This test asks the same
things in everyday words.

**What is tested.** The app as it will ship: clause search when a question matches a known clause type, BM25 otherwise.

**Contracts.** The next 20 contracts of the same random order (seed 1234) that already gave dev, final and final2.
They were training contracts of the version 2 clause model, so that model has seen them. The clause model is therefore
**trained again without them** and without near-copies of them; the refusal threshold is chosen again by cross-validation on the
remaining training contracts only. The version 2 model file is kept for repeating the final2 result.

**Questions.** 100 clause/contract pairs with a lawyers' label and 40 without, drawn the same way as before. The truth is the
lawyers' label. The wording is written by an LLM (`qwen/qwen3.8-27b` on Groq) that gets the clause type's name and official
question and is asked how a small-business owner would ask it. It never sees a contract. Six wordings per clause type; which one a pair
gets follows from the seed. Nothing is edited or dropped, including clumsy or ambiguous wordings.
In addition the same LLM writes 60 contract questions that are about none of the 41 clause types.

**Development.** The question matcher is trained and tuned only on wordings from a different LLM (`openai/gpt-oss-120b`) and on the
repository's own older questions. final3 questions are written after the matcher is committed.

**Targets (fixed), one contract searched at a time.**

| Measure | Target |
|---|---|
| Right passage in the top 5 | at least 85% |
| Question about an absent clause refused | at least 75% |
| Questions about none of the 41 types wrongly sent to clause search | at most 10% |

Also reported, without a target: answerable questions wrongly refused, questions sent to the right clause type, BM25 on the same
questions, and all 20 contracts searched together.

final3 is scored once.
