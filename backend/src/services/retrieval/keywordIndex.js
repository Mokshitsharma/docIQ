import Chunk from '../../models/Chunk.js';
import Workspace from '../../models/Workspace.js';
import config from '../../config/index.js';
import { BM25Index } from './bm25.js';
import { buildClauseIndex } from './clauseModel.js';

/**
 * BM25 index per workspace, built on first use from that workspace's chunks in Mongo and
 * rebuilt when its contentVersion changes (every ingest, delete and settings change).
 *
 * One index never holds chunks of two workspaces, so neither results nor idf statistics
 * cross tenants. Memory is bounded: all cached indexes together hold at most
 * BM25_INDEX_MAX_POSTINGS postings, least recently used evicted first. A workspace that
 * exceeds the budget alone gets `null` (the caller falls back to vector-based retrieval).
 */
const cache = new Map(); // workspaceId → { version, ids, index } | { version, tooLarge: true }
const building = new Map(); // `${workspaceId}:${version}` → Promise

export async function getKeywordIndex(workspaceId, contentVersion) {
  const id = String(workspaceId);
  const version =
    contentVersion ?? (await Workspace.findById(workspaceId).select('contentVersion').lean())?.contentVersion ?? 0;
  let entry = cache.get(id);
  if (entry?.version !== version) {
    const key = `${id}:${version}`;
    if (!building.has(key)) building.set(key, build(workspaceId, version).finally(() => building.delete(key)));
    entry = await building.get(key);
  }
  cache.delete(id); // refresh LRU position
  cache.set(id, entry);
  evict();
  return entry.tooLarge ? null : entry;
}

async function build(workspaceId, version) {
  const index = new BM25Index();
  const ids = [];
  // Fixed order, so ties rank the same after every rebuild.
  const cursor = Chunk.find({ workspaceId }).sort({ documentId: 1, ordinal: 1 }).select('text').lean().cursor();
  for await (const c of cursor) {
    ids.push(String(c._id));
    index.add(c.text);
    if (index.postingCount > config.cache.bm25MaxPostings) return { version, tooLarge: true };
  }
  return { version, ids, index };
}

/** Clause scores of the same chunks, computed on the first clause question and kept with the keyword index. */
export function getClauseIndex(workspaceId, entry) {
  entry.clauses ||= (async () => {
    const chunks = await Chunk.find({ workspaceId }).sort({ documentId: 1, ordinal: 1 }).select('documentId ordinal text').lean();
    const index = buildClauseIndex(chunks.map((c) => ({ docId: String(c.documentId), ordinal: c.ordinal, text: c.text })));
    return { ...index, ids: chunks.map((c) => String(c._id)) };
  })().catch((err) => {
    entry.clauses = null; // try again on the next question
    throw err;
  });
  return entry.clauses;
}

function evict() {
  let total = 0;
  for (const e of cache.values()) total += e.index?.postingCount || 0;
  for (const [id, e] of cache) {
    if (total <= config.cache.bm25MaxPostings && cache.size <= MAX_ENTRIES) break;
    total -= e.index?.postingCount || 0;
    cache.delete(id);
  }
}
const MAX_ENTRIES = 1000;

export const keywordIndexStats = () => ({
  workspaces: cache.size,
  postings: [...cache.values()].reduce((n, e) => n + (e.index?.postingCount || 0), 0),
});
export const clearKeywordIndexes = () => cache.clear();
