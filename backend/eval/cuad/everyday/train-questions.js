/**
 * Trains the question matcher (src/services/retrieval/questionModel.js) on the questions of the training files and the 41
 * official questions. questions-final3.json (used up, another writer) is left out: dev.js chooses the settings on it.
 *
 *   node eval/cuad/everyday/train-questions.js     # → src/services/retrieval/question-model.json, results/cuad-questions-cv4.json
 *
 * The model scored on final3 is kept in eval/cuad/models/question-model-v3.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32 } from '../../lib/metrics.js';
import { CLAUSE_MODEL_PATH } from '../../../src/services/retrieval/clauseModel.js';
import { QUESTION_MODEL_PATH, questionFeatures, questionRoute } from '../../../src/services/retrieval/questionModel.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const FOLDS = 5;
const EPOCHS = 30;
const RATE = 0.3;
const L2 = 1e-4;
const OTHER_WEIGHT = 4; // a question about something else sent to clause search costs more than the reverse
/** Chosen with dev.js: see its table in docs/REAL_DATA_EVAL.md. */
const SETTINGS = { maxOther: 0.5, maxUnsure: 0.95, minPresent: 0.45, minKnown: 0.3, maxTypes: 6, minShare: 0.05 };
const NONE = 'something else';
const CV_PATH = path.join(DIR, '../../results/cuad-questions-cv4.json');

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
        const g = (ez[k] / sum - (k === y ? 1 : 0)) * (y === K - 1 ? OTHER_WEIGHT : 1);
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
  return { classes, features, index, scale, biases: Array.from(B, (b) => Number(b.toPrecision(6))), weights: Int8Array.from(W, (w) => Math.round(w / scale)), ...SETTINGS };
}

/** The training questions with their features and a fixed fold. Topics outside the 41 types count as "something else". */
export function loadRows() {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(DIR, `questions-${name}.json`), 'utf8'));
  const sets = ['train', 'train2', 'train3', 'train4'].map(read);
  const { topics, writtenBy } = read('topics');
  const { clauses } = JSON.parse(fs.readFileSync(CLAUSE_MODEL_PATH, 'utf8'));
  const names = clauses.map((c) => c.name);
  const rng = mulberry32(99);
  const rows = [
    ...clauses.map((c) => ({ q: c.question, y: c.name })),
    ...sets.flatMap(({ types, other }) => [...Object.entries(types).flatMap(([y, qs]) => qs.map((q) => ({ q, y }))), ...other.map((q) => ({ q, y: NONE }))]),
    ...Object.entries(topics).flatMap(([t, qs]) => qs.map((q) => ({ q, y: NONE, topic: t }))),
    ...Object.values(read('unrelated').questions).flat().map((q) => ({ q, y: NONE, unrelated: true })),
  ].map((r) => ({ ...r, f: questionFeatures(r.q), fold: Math.floor(rng() * FOLDS) }));
  return { rows, classes: [...names, NONE], writtenBy: [...new Set([...sets.map((x) => x.writtenBy), writtenBy])].join(', ') };
}

/** One model per fold, trained without the questions of that fold. */
export const foldModels = ({ rows, classes }) => Array.from({ length: FOLDS }, (_, k) => fit(rows.filter((r) => r.fold !== k), classes));

function main() {
  const set = loadRows();
  const { rows, classes, writtenBy } = set;
  const share = (xs, ok) => Number((xs.filter(ok).length / xs.length).toFixed(4));
  const measure = (tested, modelOf) => {
    const route = new Map(tested.map((r) => [r, questionRoute(r.q, modelOf(r))]));
    const of = (xs) => ({ questions: xs.length, clause: share(xs, (r) => route.get(r).route === 'clause'), unsure: share(xs, (r) => route.get(r).route === 'unsure'), other: share(xs, (r) => route.get(r).route === 'other') });
    const asked = tested.filter((r) => r.y !== NONE);
    return { about_a_clause_type: asked.length ? { ...of(asked), first_type_right: share(asked, (r) => route.get(r).types?.[0].name === r.y), among_the_types: share(asked, (r) => route.get(r).types?.some((t) => t.name === r.y)) } : undefined, something_else: of(tested.filter((r) => r.y === NONE)) };
  };
  const models = foldModels(set);
  // Harder: a group of topics the model saw no question about.
  const topics = [...new Set(rows.map((r) => r.topic).filter(Boolean))];
  const without = new Map(topics.map((t) => [t, fit(rows.filter((r) => r.topic !== t), classes)]));
  const cv = { settings: SETTINGS, writtenBy, five_folds: measure(rows, (r) => models[r.fold]), topics_never_seen: measure(rows.filter((r) => r.topic), (r) => without.get(r.topic)).something_else };
  const { index: _i, ...model } = fit(rows, classes);
  fs.writeFileSync(QUESTION_MODEL_PATH, JSON.stringify({
    trainedBy: 'eval/cuad/everyday/train-questions.js', data: `${rows.length} questions: the 41 of CUAD, the others written by ${writtenBy}`,
    ...model, scale: Number(model.scale.toPrecision(6)), weights: Buffer.from(model.weights.buffer).toString('base64'),
  }) + '\n');
  fs.writeFileSync(CV_PATH, JSON.stringify(cv, null, 1) + '\n');
  console.log(JSON.stringify(cv, null, 1), `${model.features.length} features`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
