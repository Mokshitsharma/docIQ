import Chunk from '../../models/Chunk.js';
import { getEmbeddingProvider } from '../embedding/index.js';
import { getVectorStore } from './vectorStore.js';
import { withEmbeddingCache } from '../cache/index.js';
import { getKeywordIndex, getClauseIndex } from './keywordIndex.js';
import { matchClause, rankClause, unsureMatch } from './clauseModel.js';
import { questionRoute } from './questionModel.js';
import { queryCoverage } from '../query/coverage.js';
import logger from '../../utils/logger.js';

/**
 * Retrieve the most relevant chunks for a question within a workspace.
 *
 * strategy:
 *   "vector" — pure semantic similarity
 *   "hybrid" — semantic similarity blended with a BM25-lite keyword score,
 *              which helps exact terms (dates, amounts, defined terms)
 *   "bm25"   — Okapi BM25 over every chunk of the workspace (no embedding call)
 *   "hybrid-rrf" — reciprocal-rank fusion of the full BM25 and vector rankings
 *   "clause" — "bm25" with clause search on (kept for workspaces that were set to it)
 *
 * clauseSearch (default on): a question about a known contract clause type is answered by a trained
 * classifier (clauseModel.js) that also judges whether the clause exists. The strategy serves all others. Two marks tell
 * the caller what may count as a reason to refuse (answerer.js): `clause.words`, what keyword search says about a clause
 * that seems to be absent, and `unsure`, on the results for a question that may or may not be about a clause.
 *
 * "bm25", "hybrid-rrf" and clause search need a per-workspace keyword index (keywordIndex.js). A workspace
 * too large for the index's memory budget is served without clause search, and with "hybrid" instead of these strategies.
 *
 * Returns chunks hydrated from Mongo, each with a normalised `score` in [0,1].
 */
export async function retrieve(question, options = {}) {
  const { strategy, clauseSearch = strategy === 'clause' } = options;
  const chunks = await search(question, options);
  if (!clauseSearch || !chunks.length || chunks[0].clause || questionRoute(question).route !== 'unsure') return chunks;
  const kw = await getKeywordIndex(options.workspaceId, options.contentVersion);
  if (!kw || !unsureMatch(question, await getClauseIndex(options.workspaceId, kw))) return chunks;
  return chunks.map((c) => ({ ...c, unsure: true }));
}

async function search(question, {
  workspaceId,
  topK = 5,
  strategy = 'vector',
  clauseSearch = strategy === 'clause',
  embeddingProvider,
  contentVersion,
} = {}) {
  if (strategy === 'clause') strategy = 'bm25';
  if (clauseSearch && matchClause(question)) {
    const kw = await getKeywordIndex(workspaceId, contentVersion);
    if (kw) {
      const index = await getClauseIndex(workspaceId, kw);
      const ranked = rankClause(question, index, topK); // null: the workspace holds no contract
      if (ranked) {
        const chunks = await loadRanked(ranked, index.ids, workspaceId);
        if (!chunks.length || chunks[0].clause.present) return chunks;
        const words = keywordSigns(question, await loadRanked(rankBm25(question, kw.index, topK), kw.ids, workspaceId));
        return chunks.map((c) => ({ ...c, clause: { ...c.clause, words } }));
      }
    }
  }
  if (strategy === 'bm25' || strategy === 'hybrid-rrf') {
    const kw = await getKeywordIndex(workspaceId, contentVersion);
    if (kw) return retrieveWithIndex(question, kw, { workspaceId, topK, strategy, embeddingProvider });
    logger.warn(`workspace ${workspaceId} exceeds the BM25 index budget; using hybrid retrieval`);
    strategy = 'hybrid';
  }
  const embedder = withEmbeddingCache(getEmbeddingProvider(embeddingProvider));
  const store = getVectorStore();

  const [qVec] = await embedder.embed([question]);
  const overFetch = strategy === 'hybrid' ? topK * HYBRID_OVERFETCH : topK;
  const hits = await store.query(qVec, {
    topK: overFetch,
    filter: { workspaceId: String(workspaceId) },
  });

  if (hits.length === 0) return [];

  const chunkIds = hits.map((h) => h.metadata?.chunkId).filter(Boolean);
  // Defence in depth: the vector-store filter scopes by tenant, and so does this lookup.
  const chunks = await Chunk.find({ _id: { $in: chunkIds }, workspaceId }).lean();
  const byId = new Map(chunks.map((c) => [String(c._id), c]));

  const candidates = hits
    .map((h) => {
      const chunk = byId.get(String(h.metadata?.chunkId));
      if (!chunk) return null;
      return { chunk, vectorScore: clamp01((h.score + 1) / 2) };
    })
    .filter(Boolean);

  return rankCandidates(question, candidates, { strategy, topK }).map((s) => ({
    ...s.chunk,
    score: Number(s.score.toFixed(4)),
  }));
}

/** What the keyword checks see in keyword results: the best score and how many of the question's words one passage has. */
export const keywordSigns = (question, chunks) => ({ score: chunks[0]?.score ?? 0, coverage: queryCoverage(question, chunks) });

async function retrieveWithIndex(question, kw, { workspaceId, topK, strategy, embeddingProvider }) {
  let ranked;
  if (strategy === 'bm25') {
    ranked = rankBm25(question, kw.index, topK);
  } else {
    const embedder = withEmbeddingCache(getEmbeddingProvider(embeddingProvider));
    const [qVec] = await embedder.embed([question]);
    const hits = await getVectorStore().query(qVec, {
      topK: Math.min(Math.max(kw.ids.length, 1), RRF_MAX_DEPTH),
      filter: { workspaceId: String(workspaceId) },
    });
    const pos = new Map(kw.ids.map((id, i) => [id, i]));
    const vectorRanking = hits.map((h) => pos.get(String(h.metadata?.chunkId))).filter((i) => i !== undefined);
    ranked = rankRrf(question, kw.index, vectorRanking, topK);
  }
  return loadRanked(ranked, kw.ids, workspaceId);
}

async function loadRanked(ranked, ids, workspaceId) {
  if (ranked.length === 0) return [];
  // Defence in depth: the index is built per tenant, and this lookup is tenant-scoped too.
  const chunks = await Chunk.find({ _id: { $in: ranked.map((r) => ids[r.index]) }, workspaceId }).lean();
  const byId = new Map(chunks.map((c) => [String(c._id), c]));
  return ranked
    .filter((r) => byId.has(ids[r.index]))
    .map((r) => ({ ...byId.get(ids[r.index]), score: Number(r.score.toFixed(4)), ...(r.clause ? { clause: r.clause } : {}) }));
}

/**
 * Top-k by BM25. Score = share of the query's maximum possible BM25 score, in [0,1]. Shared with the eval.
 * If some chunks match but fewer than topK, chunks without a match fill up the list (score 0), as in
 * vector search: the coverage gate weighs words over the retrieved chunks, and with a single chunk of a
 * short document it would refuse questions that chunk answers.
 */
export function rankBm25(question, index, topK = 5) {
  const max = index.maxScore(question) || 1;
  const ranked = index.search(question, topK).map((r) => ({ index: r.index, score: clamp01(r.score / max) }));
  if (!ranked.length) return [];
  const matched = new Set(ranked.map((r) => r.index));
  for (let i = 0; i < index.N && ranked.length < topK; i++) if (!matched.has(i)) ranked.push({ index: i, score: 0 });
  return ranked;
}

/**
 * Reciprocal-rank fusion of the full BM25 ranking and a vector ranking (chunk indexes, best first).
 * Scores are divided by the best possible value (rank 1 in both), so they are in [0,1] but only
 * reflect rank: the confidence threshold cannot detect an out-of-scope question with them.
 */
export function rankRrf(question, index, vectorRanking, topK = 5) {
  const fused = new Map();
  const add = (i, rank) => fused.set(i, (fused.get(i) || 0) + 1 / (RRF_K + rank));
  index.search(question, index.N).forEach((r, i) => add(r.index, i + 1));
  vectorRanking.forEach((idx, i) => add(idx, i + 1));
  return [...fused.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, topK)
    .map(([idx, score]) => ({ index: idx, score: score / (2 / (RRF_K + 1)) }));
}

export const RRF_K = 60;
const RRF_MAX_DEPTH = 1000;

/**
 * Pure ranking step shared by the API and the offline eval.
 * `candidates` are `{ chunk: { text }, vectorScore }` from the vector store
 * (already over-fetched for hybrid). Returns the top-k with a `score` field.
 */
export function rankCandidates(question, candidates, { strategy = 'vector', topK = 5 } = {}) {
  let scored;
  if (strategy === 'hybrid') {
    const kwScores = keywordScores(question, candidates.map((s) => s.chunk));
    scored = candidates.map((s, i) => ({
      ...s,
      score: HYBRID_WEIGHTS.vector * s.vectorScore + HYBRID_WEIGHTS.keyword * kwScores[i],
    }));
  } else {
    scored = candidates.map((s) => ({ ...s, score: s.vectorScore }));
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

export const HYBRID_WEIGHTS = { vector: 0.7, keyword: 0.3 };
export const HYBRID_OVERFETCH = 4;

export function clamp01(x) {
  return Math.max(0, Math.min(1, x));
}

/** BM25-lite: idf-weighted term frequency, normalised to [0,1] across the candidate set. */
export function keywordScores(question, chunks) {
  const qTerms = tokenize(question);
  if (qTerms.length === 0) return chunks.map(() => 0);

  const N = chunks.length || 1;
  const df = new Map();
  const docTokens = chunks.map((c) => tokenize(c.text));
  for (const toks of docTokens) {
    for (const t of new Set(toks)) df.set(t, (df.get(t) || 0) + 1);
  }

  const raw = docTokens.map((toks) => {
    const tf = new Map();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    let score = 0;
    for (const qt of qTerms) {
      const f = tf.get(qt) || 0;
      if (!f) continue;
      const idf = Math.log(1 + (N - (df.get(qt) || 0) + 0.5) / ((df.get(qt) || 0) + 0.5));
      score += idf * (f / (f + 1.5));
    }
    return score;
  });

  const max = Math.max(...raw, 1e-9);
  return raw.map((s) => s / max);
}

function tokenize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s.$/-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

export default retrieve;
