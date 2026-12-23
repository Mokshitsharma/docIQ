import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCitations, isSupported, splitStatements } from '../src/services/query/citationCheck.js';
import { generateGroundedAnswer, REFUSAL } from '../src/services/query/answerer.js';
import { ExtractiveProvider } from '../src/services/llm/extractive.js';

const passages = [
  'The Government will pay invoices on the 30th day after receipt of a proper invoice.',
  'Either party may terminate for convenience with ninety (90) days written notice.',
  'Gifts of $20 or less per source per occasion may be accepted, up to $1,000 a year.',
];
const chunks = passages.map((text, i) => ({ text, pageNumber: 1, score: 0.9 - i * 0.1 }));
const llm = (answer) => ({ name: 'fake', complete: async () => answer });
const ask = (answer) => generateGroundedAnswer({ question: 'When are invoices paid?', chunks, llm: llm(answer) });

test('an answer without citations is reported as uncited, not as citing every passage', async () => {
  const out = await ask('The Government pays invoices on the 30th day.');
  assert.deepEqual(out.citations, []);
  assert.equal(out.citationCheck.status, 'uncited');
  assert.equal(out.grounded, false);
  assert.equal(out.refused, false);
});

test('a refusal carries no citations, also with a typographic apostrophe', async () => {
  for (const a of [REFUSAL, REFUSAL.replace("'", '’')]) {
    const out = await ask(a);
    assert.equal(out.refused, true);
    assert.equal(out.grounded, false);
    assert.deepEqual(out.citations, []);
    assert.equal(out.citationCheck.status, 'refused');
  }
});

test('markers that match no passage do not count as citations', async () => {
  const out = await ask('The Government pays invoices on the 30th day [9].');
  assert.deepEqual(out.citations, []);
  assert.equal(out.citationCheck.status, 'uncited');
});

test('a cited, matching statement is supported', async () => {
  const out = await ask('The Government pays invoices on the 30th day after receiving a proper invoice [1].');
  assert.equal(out.citationCheck.status, 'supported');
  assert.equal(out.grounded, true);
  assert.deepEqual(out.citations.map((c) => [c.marker, c.supported]), [[1, true]]);
});

test('a wrong figure or a citation to the wrong passage is unsupported', async () => {
  for (const a of [
    'The Government pays invoices on the 45th day after receipt of a proper invoice [1].',
    'The Government pays invoices on the 30th day after receipt of a proper invoice [2].',
  ]) {
    const out = await ask(a);
    assert.equal(out.citationCheck.status, 'unsupported', a);
    assert.equal(out.grounded, false);
    assert.equal(out.citations[0].supported, false);
  }
});

test('a mix of cited and uncited statements is partial', async () => {
  const out = await ask('Invoices are paid on the 30th day after receipt of a proper invoice [1]. Late payments earn double interest automatically.');
  assert.equal(out.citationCheck.status, 'partial');
  assert.deepEqual(out.citationCheck.statements.map((s) => s.supported), [true, null]);
});

test('"[1, 2]" is split into separate markers', async () => {
  const out = await ask('Invoices are paid on the 30th day after receipt, and either party may terminate with 90 days notice [1, 2].');
  assert.match(out.answer, /\[1\]\[2\]/);
  assert.deepEqual(out.citations.map((c) => c.marker), [1, 2]);
  assert.equal(out.citationCheck.status, 'supported');
});

test('figures match across spelling: words, thousands separators, ordinals', () => {
  assert.ok(isSupported('Terminate with 90 days written notice', [passages[1]]));
  assert.ok(isSupported('Terminate for convenience with forty-five days notice', ['Terminate for convenience with 45 days notice']));
  assert.ok(isSupported('Gifts accepted up to $1000 a year', [passages[2]]));
  assert.ok(!isSupported('Gifts accepted up to $100 a year', [passages[2]]));
});

test('markers belong to the sentence or clause they close', () => {
  const s = splitStatements('The fee is $5 [1] per month. The U.S. Government pays late fees monthly. [2] The cap is $9 yearly [1], and the notice period is long [2].', 3);
  assert.deepEqual(s.map((x) => x.markers), [[1], [2], [1], [2]]);
  assert.match(s[0].text, /per month/);
  assert.match(s[1].text, /^The U\.S\. Government/);
});

test('the extractive provider cites each quoted sentence, and passes its own check', async () => {
  const out = await generateGroundedAnswer({ question: 'When will the Government pay invoices, and who may terminate for convenience?', chunks, llm: new ExtractiveProvider() });
  assert.equal(out.citationCheck.status, 'supported');
  assert.ok(checkCitations(out.answer, passages).statements.every((s) => s.markers.length === 1));
});
