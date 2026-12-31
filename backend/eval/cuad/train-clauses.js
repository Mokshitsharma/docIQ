/**
 * Trains the clause model of the app (src/services/retrieval/clauseModel.js) on the lawyers' labels.
 *
 *   node eval/cuad/train-clauses.js     # → src/services/retrieval/clause-model.json, results/cuad-clause-cv4.json
 *   node eval/cuad/train-clauses.js v3  # the model scored on final3 → models/clause-model-v3.json, results/cuad-clause-cv3.json
 *   node eval/cuad/train-clauses.js v2  # the model scored on final2 → models/clause-model-v2.json, results/cuad-clause-cv.json
 *
 * Only the "train" contracts of split4.json (v3: split3.json, v2: split2.json) are used: none of the dev and final contracts
 * drawn so far, and no near-copy of them. The refusal threshold comes from 5-fold cross-validation on the train contracts:
 * the value with the highest (absent refused + answerable not refused).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { CLAUSE_DIM, CLAUSE_MODEL_PATH, clauseSentences, clauseFeatures } from '../../src/services/retrieval/clauseModel.js';
import { mulberry32 } from '../lib/metrics.js';
import { loadCuad, chunkContract, labelPosition, CLAUSE_MODEL_V2_PATH, CLAUSE_MODEL_V3_PATH, SPLIT2_PATH, SPLIT3_PATH, SPLIT4_PATH } from './cuad.js';

const FOLDS = 5;
const EPOCHS = 8;
const RATE = 0.5;
const VERSIONS = { v2: [SPLIT2_PATH, CLAUSE_MODEL_V2_PATH, 'cuad-clause-cv.json'], v3: [SPLIT3_PATH, CLAUSE_MODEL_V3_PATH, 'cuad-clause-cv3.json'] };
const [SPLIT, OUT, CV] = VERSIONS[isMainThread ? process.argv[2] : workerData.version] || [SPLIT4_PATH, CLAUSE_MODEL_PATH, 'cuad-clause-cv4.json'];
const CV_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'results', CV);

/** Every sentence of every contract with its features and, per clause type, 1 (labelled), 0 or -1 (touches a label: skipped). */
async function prepare(cuad, titles, clauses) {
  const docs = [];
  for (const title of titles) {
    const contract = cuad.get(title);
    const chunks = await chunkContract(contract);
    const labels = clauses.map((c) => contract.labels.get(c).spans.map((s) => labelPosition(contract, s)));
    const units = [];
    chunks.forEach((chunk, ci) => {
      let start = chunk.start;
      clauseSentences(chunk.text).forEach((s, i) => {
        const end = start + s.replace(/\s+/g, '').length;
        const y = labels.map((spans) => {
          const parts = spans.map((p) => [Math.min(end, p.end) - Math.max(start, p.start), p.end - p.start]).filter(([o]) => o > 0);
          return parts.some(([o, len]) => o >= len / 2 || o >= (end - start) / 2) ? 1 : parts.length ? -1 : 0;
        });
        units.push({ ci, f: clauseFeatures(s, i, chunk.ordinal), y: Int8Array.from(y) });
        start = end;
      });
    });
    docs.push({ chunks, labels, units });
  }
  return docs;
}

/** One logistic regression per clause type, AdaGrad, fixed order of the sentences. */
function fit(docs, C) {
  const W = new Float32Array(CLAUSE_DIM * C);
  const G = new Float32Array(CLAUSE_DIM * C).fill(0.01);
  const B = new Float32Array(C).fill(-4);
  const z = new Float32Array(C);
  const units = docs.flatMap((d) => d.units);
  const rng = mulberry32(1234);
  for (let e = 0; e < EPOCHS; e++) {
    for (let i = units.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [units[i], units[j]] = [units[j], units[i]];
    }
    for (const { f, y } of units) {
      const v = 1 / Math.sqrt(f.length);
      z.set(B);
      for (const i of f) for (let j = 0; j < C; j++) z[j] += W[i * C + j] * v;
      for (let j = 0; j < C; j++) {
        const g = y[j] < 0 ? 0 : 1 / (1 + Math.exp(-z[j])) - y[j];
        z[j] = Math.abs(g) < 0.003 ? 0 : g;
        B[j] -= 0.02 * z[j];
      }
      for (const i of f) {
        for (let j = 0; j < C; j++) {
          if (!z[j]) continue;
          const g = z[j] * v;
          G[i * C + j] += g * g;
          W[i * C + j] -= (RATE * g) / Math.sqrt(G[i * C + j]);
        }
      }
    }
  }
  return { W, B };
}

/** One row per contract and clause type: is it labelled, the best score, is a full label in the top 5 chunks. */
function evaluate({ W, B }, docs, C) {
  return docs.flatMap(({ chunks, labels, units }) => {
    const best = chunks.map(() => new Float32Array(C).fill(-99));
    for (const { ci, f } of units) {
      const v = 1 / Math.sqrt(f.length);
      for (let j = 0; j < C; j++) {
        let s = B[j];
        for (const i of f) s += W[i * C + j] * v;
        if (s > best[ci][j]) best[ci][j] = s;
      }
    }
    return labels.map((spans, j) => {
      const order = best.map((b, i) => [b[j], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
      return { present: spans.length > 0, z: order[0][0], hit: order.slice(0, 5).some(([, i]) => spans.some((p) => chunks[i].start <= p.start && chunks[i].end >= p.end)) };
    });
  });
}

async function job(fold) {
  const cuad = loadCuad();
  const { train } = JSON.parse(fs.readFileSync(SPLIT, 'utf8'));
  const clauses = [...cuad.get(train[0]).labels.keys()];
  const docs = await prepare(cuad, train, clauses);
  const model = fit(docs.filter((_, i) => i % FOLDS !== fold), clauses.length);
  return fold < 0 ? model : evaluate(model, docs.filter((_, i) => i % FOLDS === fold), clauses.length);
}

const inWorker = (fold) =>
  new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { fold, version: process.argv[2] }, resourceLimits: { maxOldGenerationSizeMb: 3000 } });
    w.once('message', resolve);
    w.once('error', reject);
  });

async function main() {
  const [{ W, B }, ...folds] = await Promise.all([-1, ...Array.from({ length: FOLDS }, (_, i) => i)].map(inWorker));
  const rows = folds.flat();
  const present = rows.filter((r) => r.present);
  const absent = rows.filter((r) => !r.present);
  const share = (xs, ok) => Number((xs.filter(ok).length / xs.length).toFixed(4));
  const table = Array.from({ length: 61 }, (_, i) => Number((-5 + i * 0.1).toFixed(1))).map((t) => ({
    threshold: t, absent_refused: share(absent, (r) => r.z < t), answerable_refused: share(present, (r) => r.z < t),
  }));
  const chosen = table.reduce((a, b) => (b.absent_refused - b.answerable_refused > a.absent_refused - a.answerable_refused ? b : a));

  const cuad = loadCuad();
  const { train } = JSON.parse(fs.readFileSync(SPLIT, 'utf8'));
  const clauses = [...cuad.values().next().value.labels].map(([name, l]) => ({ name, question: l.question }));
  const C = clauses.length;
  // 8-bit weights, one scale per clause type.
  const scales = clauses.map((_, j) => {
    let max = 0;
    for (let i = j; i < W.length; i += C) max = Math.max(max, Math.abs(W[i]));
    return max / 127;
  });
  const q = Int8Array.from(W, (w, i) => Math.round(w / scales[i % C]));
  fs.writeFileSync(OUT, JSON.stringify({
    trainedBy: 'eval/cuad/train-clauses.js', data: `CUAD v1 (The Atticus Project, CC BY 4.0), ${train.length} training contracts of eval/cuad/${path.basename(SPLIT)}`,
    threshold: chosen.threshold, clauses, scales: scales.map((s) => Number(s.toPrecision(6))), biases: Array.from(B, (b) => Number(b.toPrecision(6))),
    weights: Buffer.from(q.buffer).toString('base64'),
  }) + '\n');
  const cv = { method: '5-fold cross-validation on the training contracts, one index per contract', pairs: { present: present.length, absent: absent.length }, hit_at_5: share(present, (r) => r.hit), chosen, table };
  fs.writeFileSync(CV_PATH, JSON.stringify(cv, null, 1) + '\n');
  console.log(cv.pairs, 'hit@5', cv.hit_at_5, 'chosen', chosen);
}

if (isMainThread) await main();
else parentPort.postMessage(await job(workerData.fold));
