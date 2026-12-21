import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startApp } from './helpers.js';

// Public-demo guards: a daily cap on new workspaces and a global LLM budget across all workspaces.
let h;
before(async () => {
  h = await startApp({ QUOTA_MAX_WORKSPACES_PER_DAY: '2', LLM_GLOBAL_DAILY_BUDGET_USD: '0.5' });
});
after(() => h?.stop());

test('workspace creation stops at the daily cap with 429 + Retry-After', async () => {
  await h.workspace('a');
  await h.workspace('b');
  const r = await h.api.post('/api/workspaces').send({ name: 'c' });
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers['retry-after']) > 0);
});

test('global LLM budget: exceeded once all workspaces together spend the cap', async () => {
  const { globalBudgetExceeded, recordLlmCost } = await import('../src/services/query/usage.js');
  assert.equal(await globalBudgetExceeded(), false);
  await recordLlmCost(new mongoose.Types.ObjectId(), 0.3);
  assert.equal(await globalBudgetExceeded(), false);
  await recordLlmCost(new mongoose.Types.ObjectId(), 0.25); // a different workspace pushes the total over 0.5
  assert.equal(await globalBudgetExceeded(), true);
});
