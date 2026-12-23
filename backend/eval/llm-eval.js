/**
 * Answer, citation and refusal quality with a real LLM, on the 71 questions over the 5 public
 * government documents (nothing else is sent to the provider).
 *
 *   npm run eval:llm                       # Groq; needs GROQ_API_KEY in backend/.env
 *   npm run eval:llm -- --llm gemini       # or gemini / openai
 *   npm run eval:llm -- --tpm 8000 --rpd 100   # limits used to pace the calls (Groq free plan, default)
 *   npm run eval:llm -- --limit 5          # only the first 5 open questions
 *
 * One call per question, with the app's default retrieval, prompt and citation check. Every answer
 * is saved at once to eval/results/llm-<provider>.json, so the run can be stopped at any time and
 * the same command continues with the open questions. A per-minute limit is waited out; at a daily
 * limit the run stops and is continued the next day. A question without an answer stays open and is
 * reported as open. Metrics are printed only when all questions are answered.
 *
 * The 71 questions have been used to compare retrieval modes, so they are a development set.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '../src/config/index.js';
import { getLLMProvider } from '../src/services/llm/index.js';
import { BM25Index } from '../src/services/retrieval/bm25.js';
import { rankBm25 } from '../src/services/retrieval/retriever.js';
import { generateGroundedAnswer } from '../src/services/query/answerer.js';
import { loadDataset, buildChunks, isRelevant, normalize, MIN_COVERAGE } from './eval.js';
import { bootstrapMean } from './lib/metrics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const THRESHOLD = 0.15;
const TOP_K = 5;
const MAX_OUTPUT_TOKENS = 800; // answerer.js; providers count it against the token limit

export function llmMetrics(rows) {
  const boot = (xs) => {
    const b = bootstrapMean(xs.map(Number));
    return { value: b.value, ci: b.ci, n: b.n };
  };
  const summary = (refused) => {
    const answerable = rows.filter((r) => r.answerable);
    const answered = answerable.filter((r) => !refused(r));
    return {
      answer_accuracy: boot(answerable.map((r) => !refused(r) && r.hasGoldAnswer)),
      false_refusals: boot(answerable.map(refused)),
      refusal_accuracy: boot(rows.filter((r) => !r.answerable).map(refused)),
      citation_accuracy: boot(answered.map((r) => r.citesEvidence)),
      uncited_answers: boot(answered.map((r) => r.citationStatus === 'uncited')),
      overall_accuracy: boot(rows.map((r) => (r.answerable ? !refused(r) && r.hasGoldAnswer : refused(r)))),
      supported_statements: boot(answered.flatMap((r) => r.statements.map((s) => s.supported === true))),
    };
  };
  return { llm_alone: summary((r) => r.refused), with_app_gates: summary((r) => r.refused || r.gatedByApp) };
}

const DAY = 86_400_000;
const MINUTE_RETRIES = 5;

/** Is this 429 about a daily limit (stop) rather than a per-minute one (wait and go on)? */
export function isDailyLimit(err) {
  return /per day|\((?:TPD|RPD)\)|daily/i.test(err.message) || (err.retryAfterS || 0) > 600;
}

/**
 * Ask the open questions one at a time and save after each. Returns the saved state.
 * A question counts as answered only when the model returned text; anything else stays open.
 */
export async function runLlmEval({
  llm, model, spec, chunks, out, tpm = 8000, rpd = 100, limit = Infinity,
  now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log,
}) {
  const index = new BM25Index(chunks.map((c) => c.text));
  const saved = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null;
  if (saved && saved.model !== model) throw new Error(`${out} holds answers of ${saved.model}; use --out for ${model}`);
  const rows = saved?.rows || [];
  let requests = saved?.requests || []; // times of all requests, for the limit per 24 hours
  const total = spec.cases.length;
  const done = new Set(rows.map((r) => r.id));
  const open = spec.cases.filter((c) => !done.has(c.id)).slice(0, limit);
  log(`${llm.name} ${model}: ${rows.length} of ${total} answered before, ${open.length} to ask now`);

  const save = (stopped = null) => {
    const state = {
      model, dataset: 'public-docs-qa.json (development set)', retrieval: 'bm25, top 5',
      questions: total, answered: rows.length, unanswered: spec.cases.filter((c) => !rows.some((r) => r.id === c.id)).map((c) => c.id),
      complete: rows.length === total, stopped, metrics: rows.length === total ? llmMetrics(rows) : null, requests, rows,
    };
    fs.writeFileSync(`${out}.tmp`, JSON.stringify(state, null, 2) + '\n');
    fs.renameSync(`${out}.tmp`, out); // a crash while writing must not lose the earlier answers
    return state;
  };

  let nextAt = 0;
  for (const c of open) {
    const ranked = rankBm25(c.question, index, TOP_K).map((r) => ({ ...chunks[r.index], score: r.score }));
    let res;
    for (let attempt = 1; !res; attempt++) {
      requests = requests.filter((t) => now() - t < DAY);
      if (requests.length >= rpd) return save(`daily limit: ${rpd} requests in the last 24 hours; next one possible ${new Date(requests[0] + DAY).toISOString()}`);
      if (nextAt > now()) await sleep(nextAt - now());
      requests.push(now());
      const askedAt = now();
      try {
        // Refusal gates off, so the LLM's own refusals are measured; the gates are applied to the saved rows.
        const r = await generateGroundedAnswer({ question: c.question, chunks: ranked, llm, threshold: -Infinity, docNameOf: (ch) => ch.docId });
        // Prompt and the reserved output both count against the tokens-per-minute limit (about 4 characters a token).
        nextAt = askedAt + ((r.usage.promptChars / 4 + MAX_OUTPUT_TOKENS) / tpm) * 60_000;
        if (r.usage.completionChars > 0) res = r;
        else if (attempt >= 2) return save(`${c.id}: the model returned an empty answer twice; it stays open`);
      } catch (err) {
        const why = String(err.message).slice(0, 300);
        if (err.llmStatus === 429 && isDailyLimit(err)) return save(`daily limit of the provider: ${why}`);
        const wait = err.llmStatus === 429 || err.llmStatus >= 500 || err.name === 'TimeoutError';
        if (!wait || attempt > MINUTE_RETRIES) return save(`${err.llmStatus === 429 ? 'rate limit' : 'provider error'}: ${why}`);
        nextAt = now() + (err.retryAfterS ? (err.retryAfterS + 1) * 1000 : 60_000);
        log(`  ${c.id}: ${err.llmStatus || err.name}, waiting ${Math.round((nextAt - now()) / 1000)} s`);
      }
    }
    rows.push({
      id: c.id,
      answerable: Boolean(c.docId),
      answer: res.answer,
      refused: res.refused,
      gatedByApp: res.confidence < THRESHOLD || res.coverage < MIN_COVERAGE,
      hasGoldAnswer: Boolean(c.docId) && c.answers.some((a) => normalize(res.answer.replace(/\s*\[\d+\]/g, '')).includes(normalize(a))),
      citesEvidence: Boolean(c.docId) && res.citations.some((ct) => isRelevant(ct.chunk, c)),
      citationStatus: res.citationCheck.status,
      statements: res.citationCheck.statements,
    });
    save();
    log(`  ${rows.length}/${total} ${c.id} ${res.refused ? 'refused' : res.citationCheck.status}`);
  }
  return save();
}

const show = (m) => (m.n ? `${(m.value * 100).toFixed(1)}%  95% CI [${(m.ci[0] * 100).toFixed(1)}, ${(m.ci[1] * 100).toFixed(1)}]  n=${m.n}` : 'n/a');

async function main() {
  const args = process.argv.slice(2);
  const opt = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
  const name = opt('--llm', 'groq');
  const llm = getLLMProvider(name);
  if (llm.name !== name || name === 'extractive') {
    console.error(`No key for "${name}": set ${name.toUpperCase()}_API_KEY in backend/.env, then run this again.`);
    process.exit(2);
  }
  const { spec, sources } = await loadDataset();
  const state = await runLlmEval({
    llm, spec,
    model: config[name].model,
    chunks: await buildChunks(sources),
    out: opt('--out', path.join(__dirname, 'results', `llm-${name}.json`)),
    tpm: Number(opt('--tpm', 8000)),
    rpd: Number(opt('--rpd', 100)),
    limit: Number(opt('--limit', Infinity)),
  });
  if (state.stopped) console.log(`STOPPED: ${state.stopped}`);
  if (!state.complete) {
    console.log(`INCOMPLETE: ${state.answered} of ${state.questions} answered, ${state.unanswered.length} still open (counted neither right nor wrong). No accuracy yet. Run the same command again to continue.`);
    process.exitCode = state.stopped && !state.stopped.startsWith('daily limit') ? 1 : 0;
    return;
  }
  for (const [title, m] of Object.entries(state.metrics)) {
    console.log(`\n${title}`);
    for (const [k, v] of Object.entries(m)) console.log(`  ${k.padEnd(21)} ${show(v)}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
