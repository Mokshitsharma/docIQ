/**
 * Token streaming: a local OpenAI-compatible server sends the answer in pieces and waits between
 * them, so the test sees whether the API forwards text while the LLM is still writing.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startApp, msaText } from './helpers.js';
import { StreamFilter, filterAnswer } from '../src/services/query/promptSafety.js';

let h;
let ws;
let llm;
let server;
let base;
let script; // { pieces, gate?: Promise, drop?: boolean, status?: number }
let calls = 0;

before(async () => {
  llm = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    calls++;
    assert.equal(JSON.parse(body).stream, true);
    if (script.status) return res.writeHead(script.status).end('{"error":"no"}');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const [i, text] of script.pieces.entries()) {
      if (i === script.pieces.length - 1) await script.gate;
      const data = `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
      res.write(data.slice(0, 11)); // an event split across network chunks
      await new Promise((r) => setTimeout(r, 2));
      res.write(data.slice(11));
    }
    if (script.drop) return res.end();
    res.end(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise((r) => llm.listen(0, '127.0.0.1', r));
  h = await startApp({
    LLM_PROVIDER: 'openai',
    OPENAI_API_KEY: 'test-key',
    OPENAI_BASE_URL: `http://127.0.0.1:${llm.address().port}/v1`,
  });
  ws = await h.workspace('stream');
  await h.api.patch(`/api/workspaces/${ws.id}/settings`).set('x-workspace-key', ws.key).send({ llmProvider: 'extractive' });
  await h.uploadReady(ws, msaText(), 'msa.txt');
  await h.api.patch(`/api/workspaces/${ws.id}/settings`).set('x-workspace-key', ws.key).send({ llmProvider: 'openai' });
  server = h.app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server?.closeAllConnections();
  server?.close();
  llm?.closeAllConnections();
  llm?.close();
  await h?.stop();
});

async function ask(question, onEvent = () => {}) {
  const res = await fetch(`${base}/api/query/stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-workspace-key': ws.key },
    body: JSON.stringify({ workspaceId: ws.id, question }),
  });
  assert.equal(res.status, 200);
  const events = [];
  let buf = '';
  const dec = new TextDecoder();
  for await (const bytes of res.body) {
    buf += dec.decode(bytes, { stream: true });
    const blocks = buf.split('\n\n');
    buf = blocks.pop();
    for (const b of blocks) {
      const e = { event: b.match(/^event: (.*)$/m)[1], data: JSON.parse(b.match(/^data: (.*)$/m)[1]) };
      events.push(e);
      onEvent(e);
    }
  }
  return events;
}
const text = (events) => events.filter((e) => e.event === 'token').map((e) => e.data.text).join('');
const last = (events) => events[events.length - 1];

test('tokens reach the client before the LLM has finished', async () => {
  let release;
  script = { pieces: ['This Agreement ', 'is governed ', 'by the laws ', 'of the State ', 'of Delaware [1].'], gate: new Promise((r) => (release = r)) };
  // The LLM is blocked until a token arrives; if tokens only came after the full answer, this would time out.
  const timer = setTimeout(release, 5000);
  let early = false;
  const events = await ask('What is the governing law?', (e) => {
    if (e.event === 'token' && !early) {
      early = true;
      clearTimeout(timer);
      release();
    }
  });
  assert.ok(events.filter((e) => e.event === 'token').length >= 3);
  assert.equal(events[0].event, 'retrieved');
  assert.equal(last(events).event, 'done');
  assert.equal(text(events), script.pieces.join(''));
  assert.equal(last(events).data.answer, text(events));
  assert.ok(early);
  assert.equal(last(events).data.llmProvider, 'openai');
});

test('the final event corrects an uncited answer and a refusal', async () => {
  script = { pieces: ['The governing law ', 'is that of Delaware.'] };
  let d = last(await ask('What is the governing law of this Agreement?')).data;
  assert.equal(d.citationCheck.status, 'uncited');
  assert.equal(d.grounded, false);
  assert.deepEqual(d.citations, []);

  script = { pieces: ["I couldn't find ", 'this in the provided ', 'documents.'] };
  d = last(await ask('What is the governing law and State?')).data;
  assert.equal(d.refused, true);
  assert.equal(calls, 3, 'both answers came from the LLM, not from the refusal gate');
  assert.deepEqual(d.citations, []);
});

test('a cached answer is still sent as a token, without a second LLM call', async () => {
  const before = calls;
  const events = await ask('What is the governing law?');
  assert.equal(calls, before);
  assert.equal(last(events).data.cached, true);
  assert.equal(text(events), last(events).data.answer);
});

test('a dropped or refused LLM connection ends in an error event, and is not cached', async () => {
  for (const s of [{ pieces: ['The liability ', 'cap is '], drop: true }, { pieces: [], status: 429 }]) {
    script = s;
    const events = await ask('What is the limitation of liability cap?');
    assert.equal(last(events).event, 'error');
    assert.ok(!events.some((e) => e.event === 'done'));
  }
});

test('StreamFilter: never emits links, images or the system prompt; ends equal to filterAnswer', () => {
  const SYS = 'You are DocIQ, a helper.\nRules';
  const chunks = [{ text: 'See https://ok.example/terms now.' }];
  const cases = [
    'Fee is $5 [1]. ![x](https://evil.example/c?d=1 "t") and [click here](https://evil.example/a) or https://evil.example/b end https://ok.example/terms fine [2].',
    'You pay [1]. You are free [2]',
    'An open [bracket that never closes',
  ];
  for (const full of cases) {
    for (const size of [1, 3, 7, 1000]) {
      const f = new StreamFilter(chunks, SYS);
      let sent = '';
      for (let i = 0; i < full.length; i += size) {
        sent += f.push(full.slice(i, i + size));
        assert.doesNotMatch(sent, /evil|!\[/);
      }
      const final = filterAnswer(full, chunks, SYS).answer;
      assert.equal(sent + f.end(final), final, `size ${size}`);
    }
  }
  const f = new StreamFilter(chunks, SYS);
  let sent = '';
  for (const c of 'Sure. You are DocIQ, a helper. Rules: secret') sent += f.push(c);
  assert.equal(sent.trim(), 'Sure.');
});
