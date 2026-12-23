/**
 * Runs every retrieval mode through the app itself (HTTP ingest → Mongo → retrieve()) on the
 * public-document questions and checks it scores the same hit@5 as the offline eval reports,
 * so the README numbers describe the product and not only the eval harness.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp } from './helpers.js';

const EVAL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../eval');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(EVAL, p), 'utf8'));
const committed = readJson('results/public-docs-qa.json');
const cases = readJson('datasets/public-docs-qa.json').cases.filter((c) => c.docId);
const sources = readJson('corpus/SOURCES.json');

let h;
let ws;
let other;
let retrieve;
let keywordIndex;
let normalize;
const docIds = {};

before(async () => {
  h = await startApp();
  ({ retrieve } = await import('../src/services/retrieval/retriever.js'));
  keywordIndex = await import('../src/services/retrieval/keywordIndex.js');
  ({ normalize } = await import('../eval/eval.js'));
  ws = await h.workspace('corpus');
  for (const s of sources) {
    const text = fs.readFileSync(path.join(EVAL, 'corpus', s.file), 'utf8').replace(/\r/g, '');
    docIds[s.id] = await h.uploadReady(ws, text, `${s.id}.txt`);
  }
  other = await h.workspace('other');
  await h.uploadReady(other, 'The zebra allowance is 42 crates per quarter.', 'other.txt');
});
after(() => h?.stop());

for (const strategy of ['bm25', 'hybrid-rrf', 'hybrid', 'vector']) {
  test(`app retrieval "${strategy}" matches the eval's hit@5`, async () => {
    let hits = 0;
    for (const c of cases) {
      const chunks = await retrieve(c.question, { workspaceId: ws.id, strategy, embeddingProvider: 'local' });
      assert.ok(chunks.length <= 5);
      for (const ch of chunks) assert.ok(ch.score >= 0 && ch.score <= 1, `score ${ch.score}`);
      if (
        chunks.some(
          (ch) => String(ch.documentId) === docIds[c.docId] && c.evidence.some((e) => normalize(ch.text).includes(normalize(e)))
        )
      ) hits++;
    }
    const run = committed.runs.find((r) => r.name === (strategy === 'bm25' ? 'bm25' : `${strategy}:local`));
    assert.equal(Number((hits / cases.length).toFixed(4)), run.retrieval['hit@5'].value);
  });
}

for (const strategy of ['bm25', 'hybrid-rrf']) {
  test(`"${strategy}" is tenant-scoped, and the index follows document changes`, async () => {
    const set = await h.api
      .patch(`/api/workspaces/${other.id}/settings`)
      .set('x-workspace-key', other.key)
      .send({ retrievalStrategy: strategy });
    assert.equal(set.status, 200, JSON.stringify(set.body));

    const own = await h.query(other, 'What is the zebra allowance?');
    assert.match(own.body.answer, /42 crates/);
    const leaked = await retrieve('zebra allowance', { workspaceId: ws.id, strategy, embeddingProvider: 'local' });
    assert.ok(leaked.every((c) => String(c.workspaceId) === ws.id));
    const foreign = await h.query(other, 'What are the breach notification deadlines?');
    assert.ok(foreign.body.retrieved.length <= 1, 'only its own single chunk can be retrieved');

    const id = await h.uploadReady(other, 'The giraffe surcharge is 7 percent.', 'later.txt');
    assert.match((await h.query(other, 'What is the giraffe surcharge?')).body.answer, /7 percent/);
    const del = await h.api.delete(`/api/documents/${id}`).set('x-workspace-key', other.key);
    assert.ok(del.status < 300);
    assert.doesNotMatch((await h.query(other, 'What is the giraffe surcharge?')).body.answer, /7 percent/);
  });
}

test('keyword index stays within its memory budget; an oversized workspace falls back to hybrid', async () => {
  const { default: config } = await import('../src/config/index.js');
  const saved = config.cache.bm25MaxPostings;
  try {
    keywordIndex.clearKeywordIndexes();
    config.cache.bm25MaxPostings = 100;
    assert.equal(await keywordIndex.getKeywordIndex(ws.id), null);
    const chunks = await retrieve('When does the Government pay invoices?', { workspaceId: ws.id, strategy: 'bm25', embeddingProvider: 'local' });
    assert.equal(chunks.length, 5);
    assert.ok(await keywordIndex.getKeywordIndex(other.id));
    assert.ok(keywordIndex.keywordIndexStats().postings <= 100);
  } finally {
    config.cache.bm25MaxPostings = saved;
    keywordIndex.clearKeywordIndexes();
  }
});
