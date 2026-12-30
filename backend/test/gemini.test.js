// The Gemini providers against a stand-in for Google's API: what we send, and what we make of the answer.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { GeminiProvider } from '../src/services/llm/gemini.js';
import { GeminiEmbeddingProvider } from '../src/services/embedding/gemini.js';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function stub(answer) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), body });
    return new Response(JSON.stringify(answer(body)), { headers: { 'content-type': 'application/json' } });
  };
  return calls;
}

test('embeddings: batches of 100, in order, normalized', async () => {
  const calls = stub(({ requests }) => ({
    embeddings: requests.map((r) => ({ values: [Number(r.content.parts[0].text) + 1, 0] })),
  }));
  const texts = Array.from({ length: 230 }, (_, i) => String(i));
  const vectors = await new GeminiEmbeddingProvider({ apiKey: 'k' }).embed(texts);
  assert.deepEqual(calls.map((c) => c.body.requests.length), [100, 100, 30]);
  assert.match(calls[0].url, /models\/gemini-embedding-2:batchEmbedContents/);
  assert.equal(calls[2].body.requests[29].content.parts[0].text, '229');
  assert.equal(calls[0].body.requests[0].outputDimensionality, 768);
  assert.equal(vectors.length, 230);
  assert.deepEqual([...vectors[7]], [1, 0]);
});

test('embeddings: a short answer is an error, not missing vectors', async () => {
  stub(() => ({ embeddings: [{ values: [1] }] }));
  await assert.rejects(new GeminiEmbeddingProvider({ apiKey: 'k' }).embed(['a', 'b']), /1 embeddings for 2 texts/);
});

test('answers: current model, system prompt and room to think', async () => {
  const calls = stub(() => ({ candidates: [{ content: { role: 'model', parts: [{ text: 'Thirty days [1].' }] } }] }));
  const text = await new GeminiProvider({ apiKey: 'k' }).complete({ system: 'Cite.', prompt: 'Notice period?', maxTokens: 800 });
  assert.equal(text, 'Thirty days [1].');
  assert.match(calls[0].url, /models\/gemini-3\.8-flash:generateContent/);
  assert.equal(calls[0].body.systemInstruction.parts[0].text, 'Cite.');
  assert.deepEqual(calls[0].body.generationConfig, {
    maxOutputTokens: 1824,
    thinkingConfig: { thinkingLevel: 'low' },
    responseMimeType: 'text/plain',
  });
});
