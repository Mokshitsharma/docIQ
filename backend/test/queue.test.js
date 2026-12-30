// Queue mode end to end: the API puts the upload on BullMQ and the real worker process ingests it.
// Needs a Redis server: TEST_REDIS_URL=redis://localhost:6379 (CI starts one).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { startApp, msaText } from './helpers.js';

const url = process.env.TEST_REDIS_URL;
const opts = { skip: url ? false : 'set TEST_REDIS_URL to run' };
let h, queues, worker;

before(async () => {
  if (!url) return;
  h = await startApp({ USE_QUEUE: 'true', REDIS_URL: url });
  queues = await import('../src/queues/ingestionQueue.js');
  worker = spawn(process.execPath, ['src/queues/worker.js'], { env: process.env, stdio: 'inherit' });
});

after(async () => {
  if (!url) return;
  worker.kill();
  await queues.closeQueues();
  (await import('../src/config/redis.js')).getRedis().disconnect();
  await h.stop();
});

test('an upload is queued, ingested by the worker and answered', opts, async () => {
  const ws = await h.workspace();
  const res = await h.upload(ws, msaText(), 'msa.txt');
  assert.equal(res.body.ingestion, 'queued');
  const id = res.body.document._id;
  let doc;
  for (let i = 0; i < 150 && doc?.status !== 'ready'; i++) {
    await new Promise((r) => setTimeout(r, 200));
    doc = (await h.api.get(`/api/documents/${id}/status`).set('x-workspace-key', ws.key)).body;
  }
  assert.equal(doc.status, 'ready', doc.error);
  const answer = await h.query(ws, 'What is the notice period for termination?');
  assert.equal(answer.status, 200);
  assert.ok(answer.body.citations.length > 0);
});

test('a job that fails every attempt lands in the dead-letter queue', opts, async () => {
  const missing = '0123456789abcdef01234567';
  await queues.enqueueIngestion(missing);
  let dead;
  for (let i = 0; i < 150 && !dead; i++) {
    await new Promise((r) => setTimeout(r, 200));
    dead = await queues.getDeadLetterQueue().getJob(`dlq-${missing}`);
  }
  assert.match(dead.data.error, /not found/);
  await dead.remove();
});
