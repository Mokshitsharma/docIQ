/**
 * Finds contract clauses by type (governing law, audit rights, non-compete, ...). One small linear
 * classifier per clause type scores every sentence; a chunk scores as its best sentence. Trained on
 * the lawyers' labels of CUAD v1 by eval/cuad/train-clauses.js. No dependencies, no API call.
 *
 * It covers the 41 clause types of CUAD only: matchClause() returns null for any other question,
 * and the caller then uses keyword search.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bm25Tokenize } from './bm25.js';
import { classifyQuestion, loadQuestionModel, questionRoute } from './questionModel.js';

export const CLAUSE_BITS = 14;
export const CLAUSE_DIM = 1 << CLAUSE_BITS;
export const CLAUSE_MODEL_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'clause-model.json');
const MAX_WORDS = 80;

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  return (h ^ (h >>> 7)) & (CLAUSE_DIM - 1);
}

/** Sentences of a chunk; very long ones (tables, lists) are cut every 80 words. */
export function clauseSentences(text) {
  return text.split(/(?<=[.!?;:])\s+(?=[A-Z0-9("'“])/).flatMap((s) => {
    const words = s.split(/\s+/).filter(Boolean);
    const out = [];
    for (let i = 0; i < words.length; i += MAX_WORDS) out.push(words.slice(i, i + MAX_WORDS).join(' '));
    return out;
  });
}

/** Words, word pairs, sentence length, and whether the sentence opens the document (titles, parties, dates do). */
export function clauseFeatures(sentence, position, ordinal) {
  const words = sentence.toLowerCase().match(/[a-z]+|[0-9]+/g) || [];
  const out = new Set();
  let prev = '^';
  for (const raw of words) {
    const w = /^[0-9]/.test(raw) ? `0${raw.length}` : raw;
    out.add(hash(`w ${w}`));
    out.add(hash(`b ${prev} ${w}`));
    prev = w;
  }
  const place = ordinal > 0 ? 'later' : position < 1 ? '0' : position < 3 ? '1' : position < 8 ? '2' : '3';
  out.add(hash(`p ${place}`));
  out.add(hash(`l ${Math.min(6, words.length >> 3)}`));
  return Int32Array.from(out);
}

let loaded;
export function loadClauseModel() {
  return (loaded ||= readClauseModel(CLAUSE_MODEL_PATH));
}

export function readClauseModel(file) {
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  const bytes = Buffer.from(m.weights, 'base64');
  return { ...m, weights: new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length) };
}

/** Log-odds of every clause type for one sentence. */
function scoreSentence(sentence, position, ordinal, m) {
  const C = m.clauses.length;
  const f = clauseFeatures(sentence, position, ordinal);
  const z = new Float32Array(C);
  for (const i of f) for (let j = 0; j < C; j++) z[j] += m.weights[i * C + j];
  for (let j = 0; j < C; j++) z[j] = (z[j] * m.scales[j]) / Math.sqrt(f.length) + m.biases[j];
  return z;
}

/** Best sentence score per clause type for one chunk. */
export function scoreClauses(text, ordinal, m = loadClauseModel()) {
  const best = new Float32Array(m.clauses.length).fill(-99);
  clauseSentences(text).forEach((s, i) => scoreSentence(s, i, ordinal, m).forEach((v, j) => (best[j] = Math.max(best[j], v))));
  return best;
}

// Everyday ways to ask for a clause whose official question uses other words. Hand-written, checked in test/clause.test.js.
const ALIASES = [
  [/\b(governing|governed by|applicable) law\b|\bwh(ich|at)\b.{0,30}\blaws?\b.{0,20}\b(govern|appl)/i, 'Governing Law'],
  [/\bnon-?compet/i, 'Non-Compete'],
  [/\bterminat\w*\b.{0,30}\b(for convenience|without cause|at will)\b/i, 'Termination For Convenience'],
  [/\b(cap on|limit(ation)? (of|on)|maximum) liabilit/i, 'Cap On Liability'],
  [/\bliquidated damages|termination fee\b/i, 'Liquidated Damages'],
  [/\b(auto(matic(ally)?)?[- ]?renew|renewal (term|period))/i, 'Renewal Term'],
  [/\b(right to audit|audit (rights?|clause)|inspect (the )?(books|records))\b/i, 'Audit Rights'],
  [/\bright of first (refusal|offer|negotiation)\b/i, 'Rofr/Rofo/Rofn'],
  [/\bchange (of|in) control\b/i, 'Change Of Control'],
  [/\bnon-?disparag/i, 'Non-Disparagement'],
  [/\b(most[- ]favou?red[- ](nation|customer)|MFN)\b/i, 'Most Favored Nation'],
  [/\bsource code\b.{0,20}\bescrow\b/i, 'Source Code Escrow'],
  [/\bthird[- ]party beneficiar/i, 'Third Party Beneficiary'],
  [/\b(insurance (coverage|clause|requirements?)|(maintain|carry|required?)\b.{0,20}\binsurance)\b/i, 'Insurance'],
];

const words = (s) => new Set(bm25Tokenize(s).map((w) => (w.length > 4 ? w.replace(/(?:ies|s)$/, '') : w)));

/**
 * Which clause type a question asks about: { index, terms, types } or null; types: [{ index, p }], every likely type. The words of the official question decide
 * first; everyday wording goes to a small classifier (questionModel.js). everyday: false leaves that out.
 */
export function matchClause(question, m = loadClauseModel(), { everyday = true, questions } = {}) {
  m.types ||= m.clauses.map((c) => ({ terms: words(c.question), name: words(c.name) }));
  m.df ||= m.types.reduce((df, t) => { for (const w of t.terms) df.set(w, (df.get(w) || 0) + 1); return df; }, new Map());
  const asked = words(question);
  const alias = ALIASES.find(([re]) => re.test(question))?.[1];
  let best = null;
  m.types.forEach(({ terms, name }, index) => {
    let got = 0;
    let all = 0;
    for (const w of terms) {
      const idf = Math.log(1 + m.types.length / m.df.get(w));
      all += idf;
      if (asked.has(w)) got += idf;
    }
    // "Does it contain audit rights?": a name of two or more words is enough on its own.
    const named = name.size > 1 && [...name].every((w) => asked.has(w)) ? 0.8 : 0;
    // An official question of one or two words ("The date of the contract") would claim every question with "date" in it.
    const vague = everyday && terms.size < 3 && !question.toLowerCase().includes(m.clauses[index].question.toLowerCase());
    const share = Math.max(vague ? 0 : got / all, named, alias === m.clauses[index].name ? 0.8 : 0);
    if (share >= 0.7 && (!best || share > best.share || (share === best.share && terms.size > best.terms.size))) best = { index, share, terms, types: [{ index, p: 1 }] };
  });
  if (best || !everyday) return best;
  const guess = classifyQuestion(question, questions);
  if (!guess) return null;
  const types = guess.map((t) => ({ index: m.clauses.findIndex((c) => c.name === t.name), p: t.p }));
  return { index: types[0].index, share: types[0].p, terms: m.types[types[0].index].terms, types };
}

const OPENING_WORDS = 60;

/** What ranking needs from the chunks of a workspace; built once per content version. */
export function buildClauseIndex(chunks, m = loadClauseModel()) {
  const openings = new Map(); // document → words of its first chunk
  for (const c of chunks) if (c.ordinal === 0) openings.set(c.docId, words(c.text));
  const docIds = chunks.map((c) => c.docId);
  const scores = chunks.map((c) => scoreClauses(c.text, c.ordinal, m));
  const agreements = new Set(chunks.filter((c) => c.ordinal === 0 && /\bagreements?\b/i.test(c.text.split(/\s+/).slice(0, OPENING_WORDS).join(' '))).map((c) => c.docId));
  return { docIds, scores, openings, agreements, contracts: findContracts(docIds, scores, agreements, m) };
}

/**
 * The documents that look like contracts: the opening calls it an agreement, or parties or a governing law, or two other clause types, found with
 * even odds or better. A regulation or a manual has none, and clause search would only mislead there.
 */
function findContracts(docIds, scores, agreements, m) {
  const best = new Map();
  scores.forEach((s, i) => {
    const b = best.get(docIds[i]) || best.set(docIds[i], new Float32Array(s.length).fill(-99)).get(docIds[i]);
    s.forEach((v, j) => (b[j] = Math.max(b[j], v)));
  });
  const telling = ['Parties', 'Governing Law'].map((n) => m.clauses.findIndex((c) => c.name === n));
  return new Set([...best].filter(([id, b]) => (m.contractsByOpening ?? true) && agreements.has(id) || telling.some((j) => b[j] >= 0) || b.filter((v) => v >= 0).length >= 2).map(([id]) => id));
}

/** The document whose opening names what the question names ("In the agreement between A and B: ..."), or null. */
function namedDocument(question, clause, openings) {
  if (openings.size < 2) return null;
  const rest = [...words(question)].filter((w) => !clause.terms.has(w));
  const idf = rest.map((w) => {
    const df = [...openings.values()].filter((o) => o.has(w)).length;
    return df ? Math.log(1 + openings.size / df) : 0;
  });
  const total = idf.reduce((a, b) => a + b, 0);
  const ranked = [...openings].map(([id, o]) => [id, rest.reduce((s, w, i) => s + (o.has(w) ? idf[i] : 0), 0)]).sort((a, b) => b[1] - a[1]);
  return total > 0 && ranked[0][1] >= 0.6 * total && ranked[0][1] > ranked[1][1] ? ranked[0][0] : null;
}

/**
 * Top-k chunks for a question about a clause type, or null if it is about something else or no document is
 * a contract (contractsOnly: false skips that second condition).
 * clause.present is false when no sentence scores above the threshold: the documents have no such clause.
 */
export function rankClause(question, index, topK = 5, m = loadClauseModel(), options) {
  const clause = matchClause(question, m, options);
  if (!clause) return null;
  const contractsOnly = options?.contractsOnly ?? true;
  if (contractsOnly && !index.contracts.size) return null;
  const doc = namedDocument(question, clause, index.openings);
  const sure = (z) => 1 / (1 + Math.exp(m.threshold - z)); // 0.5 = the threshold
  const { types } = clause;
  const scored = index.scores
    .map((s, i) => ({ index: i, z: types.length > 1 ? types.reduce((sum, t) => sum + t.p * sure(s[t.index]), 0) : s[clause.index], s }))
    .filter((r) => (doc === null || index.docIds[r.index] === doc) && (!contractsOnly || index.contracts.has(index.docIds[r.index])));
  if (!scored.length) return null; // the question names a document that is not a contract
  const ranked = [...scored].sort((a, b) => b.z - a.z || a.index - b.index).slice(0, topK);
  if (types.length === 1) {
    const present = ranked.length > 0 && ranked[0].z >= m.threshold;
    return ranked.map((r) => ({ index: r.index, score: sure(r.z), clause: { index: clause.index, type: m.clauses[clause.index].name, present } }));
  }
  // Several likely types: the clause is there if the types that have one outweigh those that do not.
  const minPresent = (options?.questions ?? loadQuestionModel()).minPresent; // older models have none
  const best = types.map((t) => Math.max(...scored.map((r) => r.s[t.index])));
  const has = types.map((t) => scored.some((r) => r.s[t.index] >= m.threshold));
  const present = minPresent ? types.reduce((sum, t, i) => sum + t.p * sure(best[i]), 0) >= minPresent : types.reduce((sum, t, i) => sum + (has[i] ? t.p : 0), 0) >= 0.5;
  const shown = types[Math.max(0, has.indexOf(true))].index; // the type to quote
  return ranked.map((r) => ({ index: r.index, score: r.z, clause: { index: shown, type: m.clauses[shown].name, present } }));
}

/**
 * May the question be about a clause type, without a match that is certain enough for clause search? Asked only where a
 * document calls itself an agreement.
 */
export function unsureMatch(question, index, m = loadClauseModel(), options = {}) {
  const { everyday = true, questions } = options;
  return everyday && index.agreements.size > 0 && !matchClause(question, m, options) && questionRoute(question, questions).route === 'unsure';
}

/** The sentences that carry the clause, best first: [{ marker, sentence }]. Used for answers without an LLM. */
export function clauseQuotes(passages, ordinals, clauseIndex, limit = 3, m = loadClauseModel()) {
  return passages
    .flatMap((text, p) => clauseSentences(text).map((sentence, i) => ({ marker: p + 1, sentence, z: scoreSentence(sentence, i, ordinals[p], m)[clauseIndex] })))
    .filter((q) => q.z >= m.threshold)
    .sort((a, b) => b.z - a.z)
    .filter((q, i, all) => all.findIndex((o) => o.sentence === q.sentence) === i)
    .slice(0, limit)
    .map(({ marker, sentence }) => ({ marker, sentence }));
}
