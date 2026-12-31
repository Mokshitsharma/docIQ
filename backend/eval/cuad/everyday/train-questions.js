/**
 * Trains the question matcher (src/services/retrieval/questionModel.js) on questions-train.json and questions-unrelated.json.
 *
 *   node eval/cuad/everyday/train-questions.js     # → src/services/retrieval/question-model.json, results/cuad-questions-cv.json
 *
 * minKnown, the share of a question's content words the model must know, is the highest value that turns away at most 3% of the
 * clause questions. maxOther, how likely "something else" may be before a question goes to keyword search, comes from 5-fold
 * cross-validation: the highest value at which at most 3% of the other questions are taken for a clause question.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32 } from '../../lib/metrics.js';
import { QUESTION_MODEL_PATH, classifyQuestion, knownShare, questionFeatures } from '../../../src/services/retrieval/questionModel.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const FOLDS = 5;
const EPOCHS = 30;
const RATE = 0.3;
const L2 = 1e-4;
const MAX_OTHER = 0.03;
const MAX_UNKNOWN = 0.03;
const NONE = 'something else';
const CV_PATH = path.join(DIR, '../../results/cuad-questions-cv.json');

export function fit(rows, classes) {
  const count = new Map();
  for (const r of rows) for (const f of r.f) count.set(f, (count.get(f) || 0) + 1);
  const features = [...count].filter(([, n]) => n > 1).map(([f]) => f).sort();
  const index = new Map(features.map((f, i) => [f, i]));
  const K = classes.length;
  const W = new Float32Array(features.length * K);
  const G = new Float32Array(features.length * K).fill(0.01);
  const B = new Float32Array(K);
  const data = rows.map((r) => ({ y: classes.indexOf(r.y), f: r.f.map((f) => index.get(f)).filter((i) => i !== undefined) })).filter((r) => r.f.length);
  const rng = mulberry32(1234);
  for (let e = 0; e < EPOCHS; e++) {
    for (let i = data.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [data[i], data[j]] = [data[j], data[i]];
    }
    for (const { y, f } of data) {
      const v = 1 / Math.sqrt(f.length);
      const z = Array.from(B);
      for (const i of f) for (let k = 0; k < K; k++) z[k] += W[i * K + k] * v;
      const max = Math.max(...z);
      const ez = z.map((x) => Math.exp(x - max));
      const sum = ez.reduce((a, b) => a + b, 0);
      for (let k = 0; k < K; k++) {
        const g = ez[k] / sum - (k === y ? 1 : 0);
        B[k] -= 0.02 * g;
        for (const i of f) {
          const gi = g * v + L2 * W[i * K + k];
          G[i * K + k] += gi * gi;
          W[i * K + k] -= (RATE * gi) / Math.sqrt(G[i * K + k]);
        }
      }
    }
  }
  const scale = W.reduce((m, w) => Math.max(m, Math.abs(w)), 0) / 127;
  return { classes, features, index, scale, biases: Array.from(B, (b) => Number(b.toPrecision(6))), weights: Int8Array.from(W, (w) => Math.round(w / scale)), maxOther: 1, minKnown: 0 };
}

/** The training questions with their features and a fixed fold. */
export function loadRows() {
  const { types, other, writtenBy } = JSON.parse(fs.readFileSync(path.join(DIR, 'questions-train.json'), 'utf8'));
  const unrelated = Object.values(JSON.parse(fs.readFileSync(path.join(DIR, 'questions-unrelated.json'), 'utf8')).questions).flat();
  const rng = mulberry32(99);
  const rows = [...Object.entries(types).flatMap(([y, qs]) => qs.map((q) => ({ q, y }))), ...other.map((q) => ({ q, y: NONE })), ...unrelated.map((q) => ({ q, y: NONE, unrelated: true }))].map((r) => ({ ...r, f: questionFeatures(r.q), fold: Math.floor(rng() * FOLDS) }));
  return { rows, classes: [...Object.keys(types), NONE], writtenBy };
}

/** One model per fold, trained without the questions of that fold. */
export const foldModels = ({ rows, classes }) => Array.from({ length: FOLDS }, (_, k) => fit(rows.filter((r) => r.fold !== k), classes));

function main() {
  const set = loadRows();
  const { rows, classes, writtenBy } = set;
  const models = foldModels(set);
  const asked = rows.filter((r) => r.y !== NONE);
  const none = rows.filter((r) => r.y === NONE);
  const share = (xs, ok) => Number((xs.filter(ok).length / xs.length).toFixed(4));
  const known = new Map(asked.map((r) => [r, knownShare(r.q, models[r.fold])]));
  const minKnown = Array.from({ length: 20 }, (_, i) => i * 0.05).findLast((v) => share(asked, (r) => known.get(r) < v) <= MAX_UNKNOWN);
  const table = Array.from({ length: 19 }, (_, i) => Number(((i + 1) * 0.05).toFixed(2))).map((maxOther) => {
    const got = (r) => classifyQuestion(r.q, { ...models[r.fold], maxOther, minKnown });
    return { maxOther, first_type_right: share(asked, (r) => got(r)?.[0].name === r.y), among_the_types: share(asked, (r) => got(r)?.some((t) => t.name === r.y)), sent_to_keyword_search: share(asked, (r) => !got(r)), other_taken_for_clause: share(none, (r) => got(r)), unrelated_taken_for_clause: share(none.filter((r) => r.unrelated), (r) => got(r)) };
  });
  const chosen = table.findLast((r) => r.other_taken_for_clause <= MAX_OTHER);
  const { index: _i, ...model } = fit(rows, classes);
  fs.writeFileSync(QUESTION_MODEL_PATH, JSON.stringify({
    trainedBy: 'eval/cuad/everyday/train-questions.js', data: `${rows.length} questions written by ${writtenBy}`,
    ...model, maxOther: chosen.maxOther, minKnown: Number(minKnown.toFixed(2)), scale: Number(model.scale.toPrecision(6)), weights: Buffer.from(model.weights.buffer).toString('base64'),
  }) + '\n');
  fs.writeFileSync(CV_PATH, JSON.stringify({ method: '5-fold cross-validation on questions-train.json and questions-unrelated.json', questions: { clause: asked.length, other: none.length }, minKnown: Number(minKnown.toFixed(2)), chosen, table }, null, 1) + '\n');
  console.table(table);
  console.log(chosen, `minKnown ${minKnown.toFixed(2)}`, `${model.features.length} features`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
