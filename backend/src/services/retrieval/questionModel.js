/**
 * Tells which contract clause type an everyday question is about ("Can I walk away early?" → Termination
 * For Convenience), or that it is about none of them. A small softmax over words and word pairs, trained by
 * eval/cuad/everyday/train-questions.js on questions written by an LLM. No dependencies, no API call.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bm25Tokenize } from './bm25.js';

export const QUESTION_MODEL_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'question-model.json');

const stem = (w) => (w.length > 4 ? w.replace(/(?:ing|ies|ed|es|s|e|y)$/, '') : w);

/** Words and word pairs. Small words stay in: "can I" and "who" carry meaning in a short question. */
export function questionFeatures(question) {
  const words = (question.toLowerCase().replace(/[’']/g, '').match(/[a-z]+/g) || []).map(stem);
  const out = new Set();
  words.forEach((w, i) => {
    out.add(w);
    if (i) out.add(`${words[i - 1]} ${w}`);
  });
  return [...out];
}

/** Share of a question's content words that the training questions used. "Who won the world cup?" has none. */
export function knownShare(question, m = loadQuestionModel()) {
  const content = questionFeatures(bm25Tokenize(question).join(' ')).filter((f) => !f.includes(' '));
  return content.length ? content.filter((f) => m.index.has(f)).length / content.length : 1;
}

let loaded;
export function loadQuestionModel() {
  return (loaded ||= readQuestionModel(QUESTION_MODEL_PATH));
}

export function readQuestionModel(file) {
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  const bytes = Buffer.from(m.weights, 'base64');
  return { ...m, index: new Map(m.features.map((f, i) => [f, i])), weights: new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length) };
}

/**
 * Likely clause types of a question, best first: [{ name, p }], p adding up to 1; null if it is probably about
 * something else. Neighbouring types ("renewal term", "notice to stop the renewal") often share a question, so
 * the caller weighs all of them instead of trusting the first.
 */
export function classifyQuestion(question, m = loadQuestionModel()) {
  const { route, types } = questionRoute(question, m);
  return route === 'clause' ? types : null;
}

/**
 * How sure the match is: { route, types }.
 *   'clause'  a clause type is likely enough for clause search
 *   'unsure'  it may be one: keyword search answers, and other words than the document's are no reason to refuse
 *   'other'   something else: keyword search with all its checks
 */
export function questionRoute(question, m = loadQuestionModel()) {
  const K = m.classes.length;
  const T = K - 1; // the last class is "something else"
  const known = questionFeatures(question).map((f) => m.index.get(f)).filter((i) => i !== undefined);
  if (!known.length || knownShare(question, m) < m.minKnown) return { route: 'other' };
  const z = Array.from(m.biases);
  for (const i of known) for (let k = 0; k < K; k++) z[k] += (m.weights[i * K + k] * m.scale) / Math.sqrt(known.length);
  const max = Math.max(...z);
  const e = z.map((v) => Math.exp(v - max));
  const total = e.reduce((a, b) => a + b, 0);
  const other = e[T] / total;
  if (other > m.maxOther) return { route: other <= (m.maxUnsure ?? 0) ? 'unsure' : 'other' };
  const types = e.slice(0, T).map((v, k) => ({ name: m.classes[k], p: v })).sort((a, b) => b.p - a.p).slice(0, m.maxTypes ?? 4);
  const kept = types.filter((t) => t.p >= (m.minShare ?? 0.1) * types[0].p);
  const sum = kept.reduce((a, t) => a + t.p, 0);
  return { route: 'clause', types: kept.map((t) => ({ name: t.name, p: t.p / sum })) };
}
