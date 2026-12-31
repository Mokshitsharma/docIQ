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

## Added after the plan, before any final3 question was written

Developing on the 20 dev contracts and the repository's own question sets led to these choices. No target changed.

- **Matcher:** a small classifier over words and word pairs (`questionModel.js`). A question may go to up to four likely clause
  types, weighted by how likely each is.
- **Unknown words:** a question goes to keyword search if the matcher knows less than 65% of its content words, and 300 questions that
  have nothing to do with contracts were added to its training. Before that, "Who won the world cup?" was taken for a question about
  the parties. This costs a little on real clause questions and is worth it.
- **Contracts only:** clause search is skipped for documents that do not look like contracts. Without this rule questions about public rules and standards could be taken
  over by it; with it, none of 113 were.
- **No fallback:** when clause search finds no such clause, the question is refused and not passed on to BM25. Trying BM25 afterwards
  lowered both the refusals of absent clauses (84.0% to 81.9%) and the right passages (92.1% to 91.4%) on dev, with an earlier matcher.
- **Dev result to beat or miss:** right passage in the top 5 91.4%, absent refused 84.9%, answerable wrongly refused 18.6%
  (three wordings for each clause of each dev contract; BM25 alone: 67.7%, 95.8%, 79.2%).
