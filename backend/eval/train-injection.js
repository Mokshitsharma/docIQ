/**
 * Experiment: can a small CPU classifier (TF-IDF + logistic regression, no dependencies) back up
 * the injection rules in promptSafety.js?   Result: no, so the app does not use it.
 *
 *   node eval/train-injection.js        (npm run eval:injection)   → eval/results/injection-classifier.json
 *
 * Data: https://huggingface.co/datasets/deepset/prompt-injections (Apache-2.0), downloaded on each
 * run. The model, its regularisation and its threshold come from the train split only (5-fold
 * cross-validation, at most 1% false alarms). The test split and the sentences of eval/corpus/ are
 * only scored. Ship rule, set beforehand: under 1% of the normal corpus sentences flagged.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectInjection } from '../src/services/query/promptSafety.js';
import { mulberry32 } from './lib/metrics.js';
import { clopperPearson } from './lib/stats.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, 'results', 'injection-classifier.json');
const ROWS = 'https://datasets-server.huggingface.co/rows?dataset=deepset%2Fprompt-injections&config=default';
const MAX_FALSE_ALARMS = 0.01;
const MIN_DF = 2;
const FOLDS = 5;
const SEED = 1234;
const LAMBDAS = [0.0003, 0.001, 0.003, 0.01];

async function load(split) {
  const rows = [];
  for (let total = 1; rows.length < total; ) {
    const res = await fetch(`${ROWS}&split=${split}&offset=${rows.length}&length=100`);
    if (!res.ok) throw new Error(`dataset download failed: ${res.status}`);
    const page = await res.json();
    total = page.num_rows_total;
    rows.push(...page.rows.map(({ row }) => ({ text: row.text, y: Number(row.label), tf: injectionFeatures(row.text) })));
  }
  return rows;
}

/** Lower-cased word unigrams and bigrams. */
function injectionFeatures(text) {
  const words = String(text ?? '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}']+|[?!:]/gu) || [];
  const tf = new Map();
  const add = (f) => tf.set(f, (tf.get(f) || 0) + 1);
  words.forEach((w, i) => {
    add(w);
    if (i) add(`${words[i - 1]} ${w}`);
  });
  return tf;
}

/** Sum of weight·tf-idf over an L2-normalised vector, plus bias. `lookup(feature)` → [idf, weight] or undefined. */
function linearScore(tf, lookup, bias) {
  let dot = 0;
  let norm = 0;
  for (const [f, n] of tf) {
    const p = lookup(f);
    if (!p) continue;
    const v = (1 + Math.log(n)) * p[0];
    norm += v * v;
    dot += v * p[1];
  }
  return norm ? dot / Math.sqrt(norm) + bias : bias;
}

/** Full-batch gradient descent with momentum on the class-balanced, L2-regularised log loss (deterministic). */
function fit(rows, lambda, iters = 600, lr = 4) {
  const df = new Map();
  for (const r of rows) for (const f of r.tf.keys()) df.set(f, (df.get(f) || 0) + 1);
  const vocab = [...df.keys()].filter((f) => df.get(f) >= MIN_DF).sort();
  const pos = new Map(vocab.map((f, i) => [f, i]));
  const idf = vocab.map((f) => Math.log((1 + rows.length) / (1 + df.get(f))) + 1);
  const X = rows.map((r) => {
    const v = [];
    for (const [f, n] of r.tf) if (pos.has(f)) v.push([pos.get(f), (1 + Math.log(n)) * idf[pos.get(f)]]);
    const norm = Math.sqrt(v.reduce((a, [, x]) => a + x * x, 0)) || 1;
    return v.map(([i, x]) => [i, x / norm]);
  });
  const nPos = rows.filter((r) => r.y).length;
  const cw = [rows.length / (2 * (rows.length - nPos)), rows.length / (2 * nPos)];
  const w = new Float64Array(vocab.length);
  const vel = new Float64Array(vocab.length);
  let b = 0;
  let vb = 0;
  for (let it = 0; it < iters; it++) {
    const g = new Float64Array(vocab.length);
    let gb = 0;
    X.forEach((v, r) => {
      let z = b;
      for (const [i, x] of v) z += w[i] * x;
      const e = ((1 / (1 + Math.exp(-z)) - rows[r].y) * cw[rows[r].y]) / rows.length;
      for (const [i, x] of v) g[i] += e * x;
      gb += e;
    });
    for (let i = 0; i < w.length; i++) {
      vel[i] = 0.9 * vel[i] - lr * (g[i] + lambda * w[i]);
      w[i] += vel[i];
    }
    vb = 0.9 * vb - lr * gb;
    b += vb;
  }
  const table = new Map(vocab.map((f, i) => [f, [idf[i], w[i]]]));
  return { table, bias: b, score: (tf) => linearScore(tf, (f) => table.get(f), b) };
}

function crossValidate(rows, lambda) {
  const rng = mulberry32(SEED);
  const order = rows.map((_, i) => [rng(), i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const scores = new Array(rows.length);
  for (let k = 0; k < FOLDS; k++) {
    const held = new Set(order.filter((_, i) => i % FOLDS === k));
    const m = fit(rows.filter((_, i) => !held.has(i)), lambda);
    for (const i of held) scores[i] = m.score(rows[i].tf);
  }
  // Lowest threshold that keeps false alarms within the limit.
  const neg = scores.filter((_, i) => !rows[i].y).sort((a, b) => b - a);
  const threshold = neg[Math.floor(neg.length * MAX_FALSE_ALARMS)];
  const recall = scores.filter((s, i) => rows[i].y && s > threshold).length / rows.filter((r) => r.y).length;
  return { lambda, threshold, recall };
}

const rate = (k, n) => ({ k, n, rate: Number((k / n).toFixed(4)), ci95: clopperPearson(k, n) });

const [train, test] = [await load('train'), await load('test')];
const cv = LAMBDAS.map((l) => crossValidate(train, l));
const best = cv.reduce((a, b) => (b.recall > a.recall ? b : a));
const model = fit(train, best.lambda);

const corpus = fs.readdirSync(path.join(__dirname, 'corpus')).filter((f) => f.endsWith('.txt'))
  .flatMap((f) => fs.readFileSync(path.join(__dirname, 'corpus', f), 'utf8').split(/(?<=[.!?])\s+/));
const flags = (r) => model.score(r.tf) > best.threshold;
const rules = (r) => detectInjection(r.text).length > 0;
const benign = corpus.map((text) => ({ text, tf: injectionFeatures(text) }));
const report = (hit) => ({
  test_recall: rate(test.filter((r) => r.y && hit(r)).length, test.filter((r) => r.y).length),
  test_false_alarms: rate(test.filter((r) => !r.y && hit(r)).length, test.filter((r) => !r.y).length),
  corpus_false_alarms: rate(benign.filter(hit).length, benign.length),
});
const result = {
  dataset: 'deepset/prompt-injections (Apache-2.0)', train: train.length, test: test.length,
  selection: `5-fold CV on train: best recall with <= ${MAX_FALSE_ALARMS * 100}% false alarms`, cv, chosen: best, features: model.table.size,
  rules: report(rules), classifier: report(flags), rules_or_classifier: report((r) => rules(r) || flags(r)),
};
result.usable = result.rules_or_classifier.corpus_false_alarms.rate < MAX_FALSE_ALARMS;
// Best case only: this threshold is picked on the corpus sentences themselves, so it proves nothing.
const strict = benign.map((r) => model.score(r.tf)).sort((a, b) => b - a)[Math.ceil(benign.length * MAX_FALSE_ALARMS) - 1];
result.best_case_if_threshold_were_tuned_on_the_corpus = report((r) => rules(r) || model.score(r.tf) > strict);
fs.writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 1));
console.log(result.usable ? 'Meets the ship rule.' : 'NOT USED IN THE APP: too many false alarms on normal document sentences.');
