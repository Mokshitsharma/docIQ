/** The "clause" retrieval strategy: question matching, and find / refuse / answer through the HTTP app. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, FIXTURE_MSA } from './helpers.js';
import fs from 'node:fs';
import { matchClause, loadClauseModel } from '../src/services/retrieval/clauseModel.js';

const typeOf = (q) => {
  const m = matchClause(q);
  return m && loadClauseModel().clauses[m.index].name;
};

test('every official clause question maps to its own clause type, also with a contract name in front', () => {
  for (const c of loadClauseModel().clauses) {
    assert.equal(typeOf(c.question), c.name);
    assert.equal(typeOf(`In the SUPPLY AGREEMENT between Acme Inc. and Beta LLC: ${c.question}`), c.name);
  }
});

test('everyday wording maps to the clause type; other questions do not', () => {
  assert.equal(typeOf('Which law governs this agreement?'), 'Governing Law');
  assert.equal(typeOf('Can either party terminate for convenience?'), 'Termination For Convenience');
  assert.equal(typeOf('Is there a non-compete?'), 'Non-Compete');
  assert.equal(typeOf('What is the limitation of liability?'), 'Cap On Liability');
  for (const q of ['What is the invoice total?', 'What encryption standard is used?', 'Who won the world cup?', '']) assert.equal(typeOf(q), null);
});

let h;
let ws;
before(async () => {
  h = await startApp();
  ws = await h.workspace('clauses');
  await h.uploadReady(ws, fs.readFileSync(FIXTURE_MSA), 'msa.txt');
  const r = await h.api.patch(`/api/workspaces/${ws.id}/settings`).set('x-workspace-key', ws.key).send({ retrievalStrategy: 'clause' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
after(() => h?.stop());

const ask = async (question) => (await h.api.post('/api/query').set('x-workspace-key', ws.key).send({ workspaceId: ws.id, question })).body;

test('app: a clause in the contract is quoted and cited', async () => {
  const r = await ask('Which law governs this agreement?');
  assert.equal(r.refused, false);
  assert.match(r.answer, /laws? of/i);
  assert.ok(r.citations.length >= 1);
});

test('app: a clause the contract does not have is refused', async () => {
  const r = await ask('Is there a source code escrow?');
  assert.equal(r.refused, true);
  assert.equal(r.citations.length, 0);
});

test('app: other questions still use keyword search', async () => {
  const { retrieve } = await import('../src/services/retrieval/retriever.js');
  const q = 'When are invoices due?';
  const a = await retrieve(q, { workspaceId: ws.id, strategy: 'clause' });
  const b = await retrieve(q, { workspaceId: ws.id, strategy: 'bm25' });
  assert.deepEqual(a.map((c) => String(c._id)), b.map((c) => String(c._id)));
  assert.equal(a[0].clause, undefined);
});
