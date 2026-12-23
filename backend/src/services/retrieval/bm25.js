/**
 * Okapi BM25 over an in-memory list of texts (full-corpus keyword retrieval).
 *
 *   const index = new BM25Index(texts);
 *   index.search('termination notice', 5) // → [{ index, score }]
 *
 * Standard formulation: idf = ln(1 + (N - df + 0.5) / (df + 0.5)),
 * term weight = idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * len / avgLen)).
 */

const STOPWORDS = new Set(
  ('a an and are as at be by for from has have if in into is it its of on or that the their then ' +
    'there these this to was were will with what which who whom how when where does do did can may ' +
    'must shall should would could under any all such').split(' ')
);

const TF_BASE = 65536;

export function bm25Tokenize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9$.\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[.-]+|[.-]+$/g, ''))
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

/**
 * Stored as an inverted index (term → packed doc/tf numbers, about 8 bytes per posting) and never
 * keeps the texts, so an index per workspace fits on a 512 MB instance.
 */
export class BM25Index {
  constructor(texts = [], { k1 = 1.2, b = 0.75 } = {}) {
    this.k1 = k1;
    this.b = b;
    this.postings = new Map(); // term → [doc * TF_BASE + tf, ...]
    this.lens = [];
    this.totalLen = 0;
    this.postingCount = 0;
    for (const t of texts) this.add(t);
  }

  add(text) {
    const doc = this.lens.length;
    const tf = new Map();
    const toks = bm25Tokenize(text);
    for (const w of toks) tf.set(w, (tf.get(w) || 0) + 1);
    for (const [w, f] of tf) {
      const list = this.postings.get(w);
      if (list) list.push(doc * TF_BASE + f);
      else this.postings.set(w, [doc * TF_BASE + f]);
    }
    this.lens.push(toks.length);
    this.totalLen += toks.length;
    this.postingCount += tf.size;
  }

  get N() {
    return this.lens.length;
  }

  get avgLen() {
    return this.totalLen / Math.max(this.N, 1) || 1;
  }

  idf(term) {
    const df = this.postings.get(term)?.length || 0;
    return Math.log(1 + (this.N - df + 0.5) / (df + 0.5));
  }

  score(query) {
    const { k1, b, avgLen } = this;
    const scores = new Array(this.N).fill(0);
    for (const t of new Set(bm25Tokenize(query))) {
      const idf = this.idf(t);
      for (const p of this.postings.get(t) || []) {
        const doc = Math.floor(p / TF_BASE);
        const f = p % TF_BASE;
        scores[doc] += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * this.lens[doc]) / avgLen));
      }
    }
    return scores;
  }

  /**
   * Upper bound of a document's score for this query; dividing by it puts scores on a 0-1 scale.
   * Words found in no document are left out: with few documents they would outweigh every matched
   * word, and a small workspace would refuse good matches. The coverage gate judges missing words.
   */
  maxScore(query) {
    let s = 0;
    for (const t of new Set(bm25Tokenize(query))) if (this.postings.has(t)) s += this.idf(t) * (this.k1 + 1);
    return s;
  }

  /** Top-k documents by BM25 score; ties broken by index for determinism. Zero-score docs are dropped. */
  search(query, topK = 5) {
    return this.score(query)
      .map((score, index) => ({ index, score }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, topK);
  }
}

export default BM25Index;
