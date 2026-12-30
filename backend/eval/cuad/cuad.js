/**
 * CUAD v1: loading, the fixed random selection, and the position of the lawyers' labels in the chunks.
 *
 *   node eval/cuad/cuad.js     # rebuilds split.json from the seed and fails if it differs from the committed file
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
function drawContracts(cuad) {
  const drawn = [];
  const skipped = [];
  for (const title of shuffle([...cuad.keys()].sort(), SEED)) {
    const sh = shingles(cuad.get(title).text);
    const copyOf = drawn.find((d) => isNearCopy(sh, d.sh));
    if (copyOf) skipped.push({ title, nearCopyOf: copyOf.title });
    else drawn.push({ title, sh });
    if (drawn.length === 2 * CONTRACTS) break;
  }
  return { order: drawn.map((d) => d.title), skipped };
}

/** Simple random samples: 2 x 20 contracts, then 100 labelled and 40 empty contract/clause pairs in each. */
export function buildSplit(cuad) {
  const { order, skipped } = drawContracts(cuad);
  const splits = {};
  ['dev', 'final'].forEach((name, i) => {
    const contracts = order.slice(i * CONTRACTS, (i + 1) * CONTRACTS);
    const pairs = contracts.flatMap((title) => [...cuad.get(title).labels].map(([clause, l]) => ({ id: `${title}__${clause}`, present: l.spans.length > 0 })));
    const pick = (present, n, k) => {
      const pool = pairs.filter((p) => p.present === present).map((p) => p.id);
      if (pool.length < n) throw new Error(`${name}: only ${pool.length} questions with present=${present}`);
      return shuffle(pool, SEED + 1 + i * 2 + k).slice(0, n);
    };
    splits[name] = { contracts, answerable: pick(true, ANSWERABLE, 0), absent: pick(false, ABSENT, 1) };
  });
  return { source: 'CUAD v1 (The Atticus Project, CC BY 4.0), CUADv1.json', seed: SEED, idFormat: '<contract title>__<clause type>', skippedNearCopies: skipped, ...splits };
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
  const text = JSON.stringify(buildSplit(loadCuad()), null, 2) + '\n';
  if (!fs.existsSync(SPLIT_PATH)) {
    fs.writeFileSync(SPLIT_PATH, text);
    console.log(`wrote ${SPLIT_PATH}`);
  } else if (fs.readFileSync(SPLIT_PATH, 'utf8').replace(/\r/g, '') === text) {
    console.log('CHECK OK: split.json matches the seed');
  } else {
    console.error('CHECK FAILED: split.json differs from what the seed gives');
    process.exit(1);
  }
}
