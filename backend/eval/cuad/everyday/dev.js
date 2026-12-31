/**
 * Chooses how the question matcher, the clause model and keyword search work together (PLAN4.md).
 *
 *   node eval/cuad/everyday/dev.js            # the table the trainer's settings were chosen from
 *
 * The 80 contracts of the earlier evaluations with the questions of final3: used up as test data, never used for training.
 * Every question is asked of every contract, one contract at a time. Refusals follow answerer.js.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCuad, chunkContract, labelPosition, labelShare, SPLIT_PATH, SPLIT2_PATH, SPLIT3_PATH } from '../cuad.js';
import { BM25Index } from '../../../src/services/retrieval/bm25.js';
import { keywordSigns, rankBm25 } from '../../../src/services/retrieval/retriever.js';
import { buildClauseIndex, loadClauseModel, matchClause, rankClause, unsureMatch } from '../../../src/services/retrieval/clauseModel.js';
import { loadQuestionModel } from '../../../src/services/retrieval/questionModel.js';

const ANY_CONTRACT = { agreements: new Set(['contract']) }; // routes are computed once
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
const cuad = loadCuad();
const m = loadClauseModel();
const { types, other } = json(path.join(path.dirname(fileURLToPath(import.meta.url)), 'questions-final3.json'));
const asked = Object.entries(types).flatMap(([clause, qs]) => qs.map((q) => ({ q, clause })));
const base = loadQuestionModel();
const grid = [0.5, 0.55, 0.6].flatMap((maxOther) => [maxOther, 0.9, 0.95].flatMap((maxUnsure) => [0.45, 0.5, 0.55].map((minPresent) => ({ maxOther, maxUnsure, minPresent }))));
const settings = [{ maxOther: base.maxOther, maxUnsure: base.maxUnsure, minPresent: base.minPresent }, ...grid];
const n = settings.map(() => ({ present: 0, hit: 0, refused: 0, absent: 0, absentRefused: 0 }));
const titles = [json(SPLIT_PATH).dev, json(SPLIT_PATH).final, json(SPLIT2_PATH).final2, json(SPLIT3_PATH).final3].flatMap((s) => s.contracts);
const options = settings.map((s) => ({ questions: { ...base, ...s } }));
const routes = options.map((o) => asked.map(({ q }) => (matchClause(q, m, o) ? 'clause' : unsureMatch(q, ANY_CONTRACT, m, o) ? 'unsure' : 'other')));
for (const title of titles) {
  const contract = cuad.get(title);
  const chunks = await chunkContract(contract);
  const index = buildClauseIndex(chunks, m);
  const bm25 = new BM25Index(chunks.map((c) => c.text));
  asked.forEach(({ q, clause }, a) => {
    const at = contract.labels.get(clause).spans.map((s) => labelPosition(contract, s));
    const kw = rankBm25(q, bm25);
    const words = keywordSigns(q, kw.map((r) => ({ ...chunks[r.index], score: r.score })));
    const wordsFail = words.score < 0.15 || words.coverage < 0.3;
    const hits = (rs) => rs.some((r) => labelShare(chunks[r.index], title, at) === 1);
    let shared; // the ranking does not depend on the settings, only present does
    settings.forEach((s, i) => {
      const r = routes[i][a] === 'clause' ? rankClause(q, index, 5, m, options[i]) : null;
      const refused = r ? !r[0].clause.present && wordsFail : routes[i][a] === 'unsure' && index.agreements.size ? words.score < 0.15 : wordsFail;
      if (at.length) {
        n[i].present++;
        n[i].hit += r ? (shared ??= hits(r)) : hits(kw);
        n[i].refused += refused;
      } else {
        n[i].absent++;
        n[i].absentRefused += refused;
      }
    });
  });
}
const pct = (a, b) => Number(((100 * a) / b).toFixed(1));
console.log(`${n[0].present} answerable, ${n[0].absent} absent; first row: the settings of the app`);
console.table(settings.map((s, i) => ({
  ...s, top5: pct(n[i].hit, n[i].present), wronglyRefused: pct(n[i].refused, n[i].present), absentRefused: pct(n[i].absentRefused, n[i].absent),
  unrelatedToClause: pct(other.filter((q) => matchClause(q, m, options[i])).length, other.length), unrelatedUnsure: pct(other.filter((q) => unsureMatch(q, ANY_CONTRACT, m, options[i])).length, other.length),
})));
