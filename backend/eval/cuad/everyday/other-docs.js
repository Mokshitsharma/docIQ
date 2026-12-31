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
import { buildClauseIndex } from '../../../src/services/retrieval/clauseModel.js';
import { generateGroundedAnswer } from '../../../src/services/query/answerer.js';

import { appSearch } from './app-search.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const llm = getLLMProvider('extractive');
for (const [file, dir] of [[DATASET_PATH, [CORPUS_DIR]], [path.join(HERE, '../../datasets/heldout-qa.json'), [HELDOUT_DIR]]]) {
  const { spec: { cases }, sources } = await loadDataset(file, dir);
  const chunks = await buildChunks(sources);
  const bm25 = new BM25Index(chunks.map((c) => c.text));
  const clauses = buildClauseIndex(chunks);
  for (const on of [false, true]) {
    const n = { hit: 0, answerable: 0, wronglyRefused: 0, unanswerable: 0, refused: 0, toClause: 0, unsure: 0 };
    const sent = [];
    for (const c of cases) {
      const ranked = on ? appSearch(c.question, { chunks, bm25, clauses }) : rankBm25(c.question, bm25).map((r) => ({ ...chunks[r.index], score: r.score }));
      const mark = ranked[0]?.clause ? ranked[0].clause.type : ranked[0]?.unsure ? 'unsure' : null;
      if (mark) sent.push(`${c.question} → ${mark}`);
      n.toClause += Boolean(ranked[0]?.clause);
      n.unsure += Boolean(ranked[0]?.unsure);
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
