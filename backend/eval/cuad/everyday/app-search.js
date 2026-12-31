/** Clause search with its fallback, put together as in src/services/retrieval/retriever.js, but on chunks in memory. */
import { rankClause, unsureMatch } from '../../../src/services/retrieval/clauseModel.js';
import { keywordSigns, rankBm25 } from '../../../src/services/retrieval/retriever.js';

/** Top 5 passages: chunks with `score` and the marks the answerer reads (`clause`, `unsure`). */
export function appSearch(question, { chunks, bm25, clauses, model, options }) {
  const passages = (ranked) => ranked.map((r) => ({ ...chunks[r.index], score: r.score, ...(r.clause ? { clause: r.clause } : {}) }));
  const keyword = passages(rankBm25(question, bm25));
  const byClause = rankClause(question, clauses, 5, model, options);
  if (!byClause) return unsureMatch(question, clauses, model, options) ? keyword.map((c) => ({ ...c, unsure: true })) : keyword;
  const found = passages(byClause);
  if (found[0].clause.present) return found;
  const words = keywordSigns(question, keyword);
  return found.map((c) => ({ ...c, clause: { ...c.clause, words } }));
}
