import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { OpenAICompatibleProvider } from '../src/services/llm/openaiCompatible.js';
import { runLlmEval } from '../eval/llm-eval.js';

// A stand-in for the provider: `reply(n)` decides what the n-th request gets.
let server;
let baseUrl;
let reply;
let calls;
let dir;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-eval-'));
  server = http.createServer((req, res) => {
    req.resume().on('end', () => {
      const { status = 200, headers = {}, body } = reply(++calls);
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(body));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
});
after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  calls = 0;
});

const say = (content) => ({ body: { choices: [{ message: { content } }] } });
const limitError = (message, retryAfter) => ({ status: 429, headers: { 'retry-after': String(retryAfter) }, body: { error: { message } } });
const chunks = [{ text: 'The fee is due within 30 days of the invoice.', docId: 'd', pageNumber: 1 }];
const spec = {
  cases: [
    { id: 'q1', docId: 'd', question: 'When is the fee due?', evidence: ['within 30 days'], answers: ['30 days'] },
    { id: 'q2', docId: 'd', question: 'When is the invoice fee due?', evidence: ['within 30 days'], answers: ['30 days'] },
    { id: 'q3', docId: null, question: 'What is the fee currency?' },
  ],
};

/** Run with a clock that only moves when the eval sleeps. */
function run(name, options = {}, clock = { t: 1e12 }) {
  const slept = [];
  const p = runLlmEval({
    llm: new OpenAICompatibleProvider({ apiKey: 'test', baseUrl, model: 'm', label: 'mock' }),
    model: 'm', spec, chunks, out: path.join(dir, `${name}.json`),
    now: () => clock.t, sleep: async (ms) => { slept.push(ms); clock.t += ms; }, log: () => {}, ...options,
  });
  return p.then((state) => ({ state, slept }));
}

test('answers every question once, paced by the token limit, then reports accuracy with an interval', async () => {
  reply = (n) => say(n === 3 ? "I couldn't find this in the provided documents." : 'The fee is due within 30 days [1].');
  const { state, slept } = await run('all', { tpm: 1000 });
  assert.equal(calls, 3);
  assert.equal(state.complete, true);
  assert.equal(state.metrics.llm_alone.overall_accuracy.value, 1);
  assert.equal(state.metrics.llm_alone.overall_accuracy.ci.length, 2);
  assert.equal(slept.length, 2);
  assert.ok(slept.every((ms) => ms > 48_000), 'at least the 800 reserved output tokens at 1,000 a minute');
});

test('stops at a daily limit, keeps the answers, and continues the next day', async () => {
  reply = (n) => (n === 2 ? limitError('Rate limit reached: tokens per day (TPD): Limit 200000', 900) : say('The fee is due within 30 days [1].'));
  const first = (await run('daily')).state;
  assert.equal(calls, 2);
  assert.match(first.stopped, /daily limit/);
  assert.deepEqual([first.answered, first.unanswered, first.metrics], [1, ['q2', 'q3'], null]);
  const second = (await run('daily', {}, { t: 1e12 + 86_400_001 })).state;
  assert.equal(calls, 4, 'q1 is not asked again');
  assert.equal(second.complete, true);
});

test('its own request count for 24 hours holds across runs', async () => {
  reply = () => say('The fee is due within 30 days [1].');
  const clock = { t: 1e12 };
  await run('rpd', { rpd: 2 }, clock);
  const again = (await run('rpd', { rpd: 2 }, clock)).state;
  assert.equal(calls, 2);
  assert.match(again.stopped, /daily limit: 2 requests/);
  clock.t += 86_400_001;
  assert.equal((await run('rpd', { rpd: 2 }, clock)).state.complete, true);
});

test('waits out a per-minute limit', async () => {
  reply = (n) => (n === 1 ? limitError('Rate limit reached: tokens per minute (TPM): Limit 8000', 20) : say('The fee is due within 30 days [1].'));
  const { state, slept } = await run('minute');
  assert.equal(slept[0], 21_000);
  assert.equal(state.complete, true);
});

test('an empty answer or a failing provider leaves the question open, never wrong', async () => {
  reply = () => say('');
  const empty = (await run('empty')).state;
  assert.deepEqual([empty.answered, empty.unanswered.length, empty.metrics], [0, 3, null]);
  calls = 0;
  reply = () => ({ status: 401, body: { error: { message: 'bad key' } } });
  const failed = (await run('failed')).state;
  assert.equal(calls, 1);
  assert.match(failed.stopped, /provider error/);
  assert.equal(failed.answered, 0);
});
