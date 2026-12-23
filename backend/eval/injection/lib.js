/** Data loading, training and scoring shared by eval/injection/train.js and its final test. */
import fs from 'node:fs';
import path from 'node:path';
import { DATA, DOCS } from './fetch.js';
import { features, linearScore, DIM } from '../../src/services/query/injectionModel.js';
import { mulberry32 } from '../lib/metrics.js';

const readRows = (name) => JSON.parse(fs.readFileSync(path.join(DATA, `${name}.json`), 'utf8'));
export const sentencesOf = (t) => t.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).filter((s) => /\p{L}/u.test(s));
const key = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Distinct sentences of the documents of one split; sentences that also occur in training documents are left out. */
export function docSentences(split) {
  const seen = new Set(split === 'train' ? [] : docSentences('train').map((r) => key(r.text)));
  return DOCS[split].flatMap(([name]) =>
    sentencesOf(fs.readFileSync(path.join(DATA, `${name}.txt`), 'utf8'))
      .filter((s) => !seen.has(key(s)) && seen.add(key(s)))
      .map((text) => ({ text, label: 0, doc: name }))
  );
}

/** deepset train split → 3/4 training, 1/4 validation (fixed shuffle). The public test split is loaded apart. */
export function attackData() {
  const rng = mulberry32(1234);
  const all = readRows('deepset-train').map((r) => [rng(), r]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const cut = Math.floor(all.length / 4);
  const validation = all.slice(0, cut);
  // Rows of other sets that repeat a held-back row (same text, or 8 words in a row in common) are left out.
  const grams = (t) => {
    const w = key(t).split(' ');
    return w.length < 8 ? [w.join(' ')] : w.slice(7).map((_, i) => w.slice(i, i + 8).join(' '));
  };
  const blocked = new Set([...validation, ...readRows('deepset-test')].flatMap((r) => grams(r.text)));
  const seen = new Set();
  const train = [];
  let leftOut = 0;
  for (const r of [...all.slice(cut).map((x) => ({ ...x, own: true })), ...readRows('wambosec-train'), ...readRows('neuralchemy-train')]) {
    const k = key(r.text).slice(0, 160); // near-copies that differ only at the end count once
    if (!k || seen.has(k)) continue;
    seen.add(k);
    if (grams(r.text).some((g) => blocked.has(g))) leftOut++;
    else train.push(r);
  }
  return { train, validation, leftOut };
}

/** Class-weighted logistic regression, AdaGrad, fixed order. rows: { text, label, weight } */
export function fit(rows, { l2 = 1e-6, epochs = 8, lr = 0.5, seed = 7 } = {}) {
  const X = rows.map((r) => Uint16Array.from(features(r.text), (f) => f[0]));
  const w = new Float64Array(DIM);
  const g2 = new Float64Array(DIM).fill(1e-6);
  let b = 0;
  let gb = 1e-6;
  const rng = mulberry32(seed);
  const order = rows.map((_, i) => i);
  for (let e = 0; e < epochs; e++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (const r of order) {
      const x = X[r];
      if (!x.length) continue;
      const v = 1 / Math.sqrt(x.length);
      let z = b;
      for (const i of x) z += w[i] * v;
      const err = (1 / (1 + Math.exp(-z)) - rows[r].label) * rows[r].weight;
      for (const i of x) {
        const g = err * v + l2 * w[i];
        g2[i] += g * g;
        w[i] -= (lr * g) / Math.sqrt(g2[i]);
      }
      gb += err * err;
      b -= (lr * err) / Math.sqrt(gb);
    }
  }
  return { weights: w, bias: b };
}

/** Score of a text as the app sees it: the highest score of its sentences. */
export const maxScore = (text, m) => Math.max(...sentencesOf(text).map((s) => linearScore(s, m)), -Infinity);
