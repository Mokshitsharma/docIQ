/** Clause search (on by default): question matching, and find / refuse / answer through the HTTP app. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, FIXTURE_MSA } from './helpers.js';
import fs from 'node:fs';
import { buildClauseIndex, matchClause, loadClauseModel, rankClause } from '../src/services/retrieval/clauseModel.js';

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
  for (const q of ['What is the invoice total?', 'What encryption standard is used?', 'How do I reset my password?', 'Who won the world cup?', '']) assert.equal(typeOf(q), null);
});

test('everyday wording without any legal term is recognised by the question classifier', () => {
  assert.equal(typeOf("Which state's rules apply if we end up in a fight over this contract?"), 'Governing Law');
  assert.equal(typeOf('Can they look through our books to check the numbers?'), 'Audit Rights');
  const m = loadClauseModel();
  assert.equal(matchClause('Can they look through our books to check the numbers?', m, { everyday: false }), null);
});

test('clause search leaves documents that are not contracts alone', () => {
  const chunk = (docId, ordinal, text) => ({ docId, ordinal, text });
  const manual = [chunk('manual', 0, 'Coffee machine. Fill the water tank before the first use.'), chunk('manual', 1, 'Clean the filter every week with warm water.')];
  const contract = [chunk('msa', 0, 'This Services Agreement is entered into by and between Acme Inc. ("Company") and Beta LLC ("Supplier").'), chunk('msa', 1, 'This Agreement shall be governed by and construed in accordance with the laws of the State of New York.')];
  const q = 'Which law governs this agreement?';
  assert.equal(rankClause(q, buildClauseIndex(manual)), null);
  const ranked = rankClause(q, buildClauseIndex([...manual, ...contract]));
  assert.equal(ranked[0].index, 3);
  assert.ok(ranked.every((r) => r.index >= 2));
});

let h;
let ws;
before(async () => {
  h = await startApp();
  ws = await h.workspace('clauses');
  await h.uploadReady(ws, fs.readFileSync(FIXTURE_MSA), 'msa.txt');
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
  const a = await retrieve(q, { workspaceId: ws.id, strategy: 'bm25', clauseSearch: true });
  const b = await retrieve(q, { workspaceId: ws.id, strategy: 'bm25' });
  assert.deepEqual(a.map((c) => String(c._id)), b.map((c) => String(c._id)));
  assert.equal(a[0].clause, undefined);
});

test('app: clause search is on by default and a workspace can turn it off', async () => {
  const { retrieve } = await import('../src/services/retrieval/retriever.js');
  const q = 'Is there a source code escrow?';
  const set = (body) => h.api.patch(`/api/workspaces/${ws.id}/settings`).set('x-workspace-key', ws.key).send(body);
  assert.ok((await retrieve(q, { workspaceId: ws.id, strategy: 'clause' }))[0].clause); // the older setting still means clause search
  assert.equal((await set({ clauseSearch: 'no' })).status, 400);
  const off = await set({ clauseSearch: false });
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.equal((await retrieve(q, { workspaceId: ws.id, strategy: 'bm25', clauseSearch: false }))[0]?.clause, undefined);
  assert.equal((await set({ clauseSearch: true })).status, 200);
});
