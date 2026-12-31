/**
 * Does clause search get in the way on documents that are not contracts? The repository's own questions over
 * public documents (rules, standards, one policy), answered with clause search off and on.
 *
 *   node eval/cuad/everyday/other-docs.js
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildChunks, isRelevant, loadDataset, CORPUS_DIR, HELDOUT_DIR, DATASET_PATH, MIN_COVERAGE } from '../../eval.js';
import { getLLMProvider } from '../../../src/services/llm/index.js';
import { BM25Index } from '../../../src/services/retrieval/bm25.js';
import { rankBm25 } from '../../../src/services/retrieval/retriever.js';
import { buildClauseIndex, rankClause } from '../../../src/services/retrieval/clauseModel.js';
import { generateGroundedAnswer } from '../../../src/services/query/answerer.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const llm = getLLMProvider('extractive');
for (const [file, dir] of [[DATASET_PATH, [CORPUS_DIR]], [path.join(HERE, '../../datasets/heldout-qa.json'), [HELDOUT_DIR]]]) {
  const { spec: { cases }, sources } = await loadDataset(file, dir);
  const chunks = await buildChunks(sources);
  const bm25 = new BM25Index(chunks.map((c) => c.text));
  const clauses = buildClauseIndex(chunks);
  for (const on of [false, true]) {
    const n = { hit: 0, answerable: 0, wronglyRefused: 0, unanswerable: 0, refused: 0, toClause: 0 };
    const sent = [];
    for (const c of cases) {
      const byClause = on ? rankClause(c.question, clauses) : null;
      if (byClause) { n.toClause++; sent.push(`${c.question} → ${byClause[0].clause.type}`); }
      const ranked = (byClause ?? rankBm25(c.question, bm25)).map((r) => ({ ...chunks[r.index], score: r.score, ...(r.clause ? { clause: r.clause } : {}) }));
      const out = await generateGroundedAnswer({ question: c.question, chunks: ranked, llm, threshold: 0.15, minCoverage: MIN_COVERAGE });
      if (c.evidence?.length) {
        n.answerable++;
        n.hit += ranked.some((r) => isRelevant(r, c));
        n.wronglyRefused += out.refused;
      } else {
        n.unanswerable++;
        n.refused += out.refused;
      }
    }
    console.log(path.basename(file), 'clause search', on ? 'on ' : 'off', JSON.stringify(n));
    if (on) for (const s of sent) console.log('   ', s);
  }
}
