import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ExtractiveProvider } from '../src/services/llm/extractive.js';
import { buildPrompt } from '../src/services/query/promptSafety.js';

const ask = (question, ...texts) =>
  new ExtractiveProvider().complete({ prompt: buildPrompt(question, texts.map((text) => ({ text, pageNumber: 1 }))).prompt });

test('a rare question word outweighs words that every sentence contains', async () => {
  const filler = 'The supplier delivers goods to the buyer. The supplier invoices the buyer for goods. The buyer accepts goods from the supplier. ';
  const answer = await ask('When does the supplier insure goods for the buyer?', `${filler}The supplier will insure cargo within 5 days.`);
  assert.match(answer, /^The supplier will insure cargo within 5 days\. \[1\]/);
});

test('word endings do not hide a match', async () => {
  const answer = await ask('How are late payments penalised?', 'The parties met in Pune. A late payment is penalised at 2 percent. The office is closed on Sunday.');
  assert.match(answer, /^A late payment is penalised at 2 percent\. \[1\]/);
});

test('identifiers with dots, dashes and digits are matched as one word', async () => {
  const answer = await ask('What does control AB.CD-02 state?', 'A control is a rule that a control owner states. AB.CD-01: Doors are locked. AB.CD-02: Windows are closed.');
  assert.match(answer, /AB\.CD-02: Windows are closed/);
  assert.doesNotMatch(answer, /AB\.CD-01/);
});

test('a lead-in ending with a colon keeps the text it introduces', async () => {
  const answer = await ask('What are the four grades?', 'There are four grades: A, B, C and D. The office is closed on Sunday.');
  assert.match(answer, /A, B, C and D/);
});

test('refuses when the passages share too little with the question', async () => {
  assert.match(await ask('What encryption cipher protects backups?', 'The fee is due in 30 days. The office is closed on Sunday.'), /couldn't find this/);
});
