/**
 * Everyday wording on the 20 dev contracts, to choose how the matcher and the clause model work together.
 *
 *   node eval/cuad/everyday/dev.js
 *
 * Every clause type of every dev contract, three wordings each from questions-train.json. Each question is matched by a
 * model trained without it (5 folds).
 */
import { loadCuad, chunkContract, labelPosition, labelShare } from '../cuad.js';
import { mulberry32 } from '../../lib/metrics.js';
import { readFileSync } from 'node:fs';
import { SPLIT_PATH } from '../cuad.js';
import { buildClauseIndex, loadClauseModel, rankClause } from '../../../src/services/retrieval/clauseModel.js';
import { loadQuestionModel } from '../../../src/services/retrieval/questionModel.js';
import { BM25Index } from '../../../src/services/retrieval/bm25.js';
import { rankBm25 } from '../../../src/services/retrieval/retriever.js';
import { queryCoverage } from '../../../src/services/query/coverage.js';
import { foldModels, loadRows } from './train-questions.js';

const cuad = loadCuad();
const set = loadRows();
const models = foldModels(set).map((m) => ({ ...m, maxOther: loadQuestionModel().maxOther, minKnown: loadQuestionModel().minKnown }));
const rng = mulberry32(5);
const FALLBACK = process.argv.includes('--fallback');
const n = { present: 0, hit: 0, refused: 0, bmHit: 0, absent: 0, absentRefused: 0, bmAbsentRefused: 0, bmRefused: 0 };
for (const title of JSON.parse(readFileSync(SPLIT_PATH, 'utf8')).dev.contracts) {
  const contract = cuad.get(title);
  const chunks = await chunkContract(contract);
  const index = buildClauseIndex(chunks, loadClauseModel());
  const bm25 = new BM25Index(chunks.map((c) => c.text));
  for (const [clause, { spans }] of contract.labels) {
    const at = spans.map((s) => labelPosition(contract, s));
    const pool = set.rows.filter((r) => r.y === clause);
    for (let k = 0; k < 3; k++) {
      const row = pool[Math.floor(rng() * pool.length)];
      const kw = rankBm25(row.q, bm25);
      const kwRefuses = !kw.length || kw[0].score < 0.15 || queryCoverage(row.q, kw.map((r) => chunks[r.index])) < 0.3;
      let ranked = rankClause(row.q, index, 5, loadClauseModel(), { questions: models[row.fold] });
      if (FALLBACK && ranked && !ranked[0].clause.present) ranked = null;
      const refused = ranked ? !ranked[0].clause.present : kwRefuses;
      const hit = (rs) => rs.some((r) => labelShare(chunks[r.index], title, at) === 1);
      if (at.length) {
        n.present++;
        n.hit += hit(ranked ?? kw);
        n.bmHit += hit(kw);
        n.refused += refused;
        n.bmRefused += kwRefuses;
      } else {
        n.absent++;
        n.absentRefused += refused;
        n.bmAbsentRefused += kwRefuses;
      }
    }
  }
}
const pct = (a, b) => `${((100 * a) / b).toFixed(1)}%`;
console.log(`${n.present} answerable, ${n.absent} absent`);
console.log(`clause search + BM25: right passage in top 5 ${pct(n.hit, n.present)}, wrongly refused ${pct(n.refused, n.present)}, absent refused ${pct(n.absentRefused, n.absent)}`);
console.log(`BM25 alone:           right passage in top 5 ${pct(n.bmHit, n.present)}, wrongly refused ${pct(n.bmRefused, n.present)}, absent refused ${pct(n.bmAbsentRefused, n.absent)}`);
