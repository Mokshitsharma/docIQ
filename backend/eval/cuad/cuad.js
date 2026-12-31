/**
 * CUAD v1: loading, the fixed random selection, and the position of the lawyers' labels in the chunks.
 *
 *   node eval/cuad/cuad.js     # rebuilds split.json and split2.json to split4.json from the seed; fails if they differ from the committed files
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32 } from '../lib/metrics.js';
import { parseDocument } from '../../src/services/ingestion/parser.js';
import { chunkPages } from '../../src/services/ingestion/chunker.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_PATH = path.join(__dirname, 'data', 'CUADv1.json');
export const SPLIT_PATH = path.join(__dirname, 'split.json');
export const SPLIT2_PATH = path.join(__dirname, 'split2.json');
export const CLAUSE_MODEL_V2_PATH = path.join(__dirname, 'models', 'clause-model-v2.json'); // the model scored on final2
export const CLAUSE_MODEL_V3_PATH = path.join(__dirname, 'models', 'clause-model-v3.json'); // ... on final3, with question-model-v3.json
export const QUESTION_MODEL_V3_PATH = path.join(__dirname, 'models', 'question-model-v3.json');
export const SPLIT3_PATH = path.join(__dirname, 'split3.json');
export const SPLIT4_PATH = path.join(__dirname, 'split4.json');

const SEED = 1234;
const CONTRACTS = 20;
const ANSWERABLE = 100;
const ABSENT = 40;
const CHUNK = { chunkSize: 800, chunkOverlap: 100 }; // app defaults, as in eval.js

export const squash = (s) => s.replace(/\s+/g, ' ').trim();
const strip = (s) => s.replace(/\s+/g, '');

/** title → { title, text, labels: Map(clause type → { question, spans: [{ text, start }] }) } */
export function loadCuad() {
  if (!fs.existsSync(DATA_PATH)) throw new Error('CUAD is not downloaded: run "node eval/cuad/download.js" first');
  const byTitle = new Map();
  for (const d of JSON.parse(fs.readFileSync(DATA_PATH, 'utf8')).data) {
    const { context, qas } = d.paragraphs[0];
    const labels = new Map();
    for (const q of qas) {
      labels.set(q.id.slice(q.id.lastIndexOf('__') + 2), {
        // CUAD's question is 'Highlight the parts ... related to "X" ... Details: <question>'. The part
        // after "Details:" is the question the lawyers answered; it is used word for word.
        question: squash(q.question.split('Details:')[1]),
        spans: q.answers.map((a) => ({ text: a.text, start: a.answer_start })),
      });
    }
    byTitle.set(d.title, { title: d.title, text: context, labels });
  }
  return byTitle;
}

function shuffle(xs, seed) {
  const rng = mulberry32(seed);
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** All 8-word sequences of a text. */
function shingles(text) {
  const w = text.toLowerCase().match(/[a-z0-9]+/g) || [];
  return new Set(w.slice(7).map((_, i) => w.slice(i, i + 8).join(' ')));
}

/** CUAD holds some contracts twice: a near-copy shares at least half the word sequences of the shorter text. */
function isNearCopy(a, b) {
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  return [...small].filter((x) => large.has(x)).length >= small.size / 2;
}

/** The first 40 contracts of the random order, skipping near-copies of contracts already drawn. */
function drawContracts(cuad, count = 2 * CONTRACTS) {
  const drawn = [];
  const skipped = [];
  for (const title of shuffle([...cuad.keys()].sort(), SEED)) {
    const sh = shingles(cuad.get(title).text);
    const copyOf = drawn.find((d) => isNearCopy(sh, d.sh));
    if (copyOf) skipped.push({ title, nearCopyOf: copyOf.title });
    else drawn.push({ title, sh });
    if (drawn.length === count) break;
  }
  return { order: drawn.map((d) => d.title), skipped, drawn };
}

/** Simple random samples: 100 labelled and 40 empty contract/clause pairs of the split's 20 contracts. */
function drawQuestions(cuad, contracts, name, i, answerable = ANSWERABLE, absent = ABSENT) {
  const pairs = contracts.flatMap((title) => [...cuad.get(title).labels].map(([clause, l]) => ({ id: `${title}__${clause}`, present: l.spans.length > 0 })));
  const pick = (present, n, k) => {
    const pool = pairs.filter((p) => p.present === present).map((p) => p.id);
    if (pool.length < n) throw new Error(`${name}: only ${pool.length} questions with present=${present}`);
    return shuffle(pool, SEED + 1 + i * 2 + k).slice(0, n);
  };
  return { contracts, answerable: pick(true, answerable, 0), absent: pick(false, absent, 1) };
}

export function buildSplit(cuad) {
  const { order, skipped } = drawContracts(cuad);
  const splits = Object.fromEntries(['dev', 'final'].map((name, i) => [name, drawQuestions(cuad, order.slice(i * CONTRACTS, (i + 1) * CONTRACTS), name, i)]));
  return { source: 'CUAD v1 (The Atticus Project, CC BY 4.0), CUADv1.json', seed: SEED, idFormat: '<contract title>__<clause type>', skippedNearCopies: skipped, ...splits };
}

/**
 * Second unseen test, for the version improved after "final" was scored: the next 20 contracts of the
 * same random order, questions drawn the same way. train: all contracts outside the three test sets
 * that are not near-copies of any contract in them.
 */
export function buildSplit2(cuad) {
  return buildLaterSplit(cuad, 'final2', 2);
}

/** Everyday-wording test (everyday/PLAN.md): the next 20 contracts, taken out of the training contracts of split2. */
export function buildSplit3(cuad) {
  return buildLaterSplit(cuad, 'final3', 3);
}

/** Fallback test (everyday/PLAN4.md): the next 40 contracts, with twice the questions. */
export function buildSplit4(cuad) {
  return buildLaterSplit(cuad, 'final4', 4, 2);
}

function buildLaterSplit(cuad, name, i, size = 1) {
  const { order, drawn } = drawContracts(cuad, (i + size) * CONTRACTS);
  const used = new Set(order);
  const nearCopies = [];
  const train = [...cuad.keys()].sort().filter((title) => {
    if (used.has(title)) return false;
    const sh = shingles(cuad.get(title).text);
    const copy = drawn.some((d) => isNearCopy(sh, d.sh));
    if (copy) nearCopies.push(title);
    return !copy;
  });
  return { seed: SEED, [name]: drawQuestions(cuad, order.slice(i * CONTRACTS), name, i, size * ANSWERABLE, size * ABSENT), excludedNearCopies: nearCopies, train };
}

/**
 * Chunks of one contract with their position in the text. Positions count non-whitespace characters
 * only, because the chunker changes whitespace and nothing else.
 */
export async function chunkContract({ title, text }) {
  const { pages } = await parseDocument(Buffer.from(text), 'txt');
  const full = strip(text);
  let prev = { start: 0, end: 0 };
  const chunks = chunkPages(pages, CHUNK).map((c) => {
    const s = strip(c.text);
    // A chunk starts inside the previous one (overlap) or right after it, and ends later than it.
    const start = full.indexOf(s, Math.max(prev.start, prev.end - s.length + 1));
    if (start < 0 || start > prev.end) throw new Error(`${title}: chunk ${c.ordinal} not found in the text`);
    prev = { start, end: start + s.length };
    return { ...c, docId: title, ...prev };
  });
  if (prev.end !== full.length) throw new Error(`${title}: chunks do not cover the text`);
  return chunks;
}

/** Position of a label in the same non-whitespace coordinates. */
export function labelPosition(contract, span) {
  if (contract.text.slice(span.start, span.start + span.text.length) !== span.text) throw new Error(`${contract.title}: label text and position disagree`);
  const start = strip(contract.text.slice(0, span.start)).length;
  return { start, end: start + strip(span.text).length };
}

/** Largest share of one label that lies inside the chunk (1 = the chunk holds a complete label). */
export function labelShare(chunk, title, positions) {
  if (chunk.docId !== title) return 0;
  return Math.max(0, ...positions.map((p) => (Math.min(chunk.end, p.end) - Math.max(chunk.start, p.start)) / (p.end - p.start)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cuad = loadCuad();
  for (const [file, build] of [[SPLIT_PATH, buildSplit], [SPLIT2_PATH, buildSplit2], [SPLIT3_PATH, buildSplit3], [SPLIT4_PATH, buildSplit4]]) {
    const text = JSON.stringify(build(cuad), null, 2) + '\n';
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, text);
      console.log(`wrote ${file}`);
    } else if (fs.readFileSync(file, 'utf8').replace(/\r/g, '') === text) {
      console.log(`CHECK OK: ${path.basename(file)} matches the seed`);
    } else {
      console.error(`CHECK FAILED: ${path.basename(file)} differs from what the seed gives`);
      process.exit(1);
    }
  }
}
