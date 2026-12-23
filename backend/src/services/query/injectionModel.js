/**
 * Small linear classifier for instruction-like sentences: hashed word and character n-grams,
 * logistic regression, int8 weights. No dependencies. Trained by eval/injection/train.js.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BITS = 15;
export const DIM = 1 << BITS;

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  return (h ^ (h >>> 7)) & (DIM - 1);
}

/** L2-normalised hashed features as [index, value] pairs: words, word pairs, 4-character pieces. */
export function features(text) {
  const words = String(text ?? '').normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'").match(/[\p{L}]+(?:'\p{L}+)?|\p{N}+|[?!:"]/gu)?.slice(0, 400) || [];
  const seen = new Set();
  let prev = '^';
  for (const raw of words) {
    const w = /^\p{N}+$/u.test(raw) ? '0' : raw;
    seen.add(hash(`w ${w}`));
    seen.add(hash(`b ${prev} ${w}`));
    prev = w;
    const p = ` ${w} `;
    for (let i = 0; i + 4 <= p.length; i++) seen.add(hash(`c ${p.slice(i, i + 4)}`));
  }
  const v = 1 / Math.sqrt(seen.size || 1);
  return [...seen].map((i) => [i, v]);
}

export function linearScore(text, { weights, bias, scale = 1 }) {
  let z = 0;
  for (const [i, v] of features(text)) z += weights[i] * v;
  return z * scale + bias;
}

export const MODEL_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'injection-model.json');

let loaded;
export function loadModel() {
  if (!loaded) {
    const m = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf8'));
    const bytes = Buffer.from(m.weights, 'base64');
    loaded = { ...m, weights: new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length) };
  }
  return loaded;
}

/** True when the sentence reads like an instruction to an AI system. */
export function looksLikeInstruction(sentence) {
  const m = loadModel();
  return linearScore(sentence, m) > m.threshold;
}
