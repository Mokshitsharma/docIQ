/**
 * Answer, citation and refusal quality with a real LLM, on the 71 questions over the 5 public
 * government documents (nothing else is sent to the provider).
 *
 *   npm run eval:llm                       # Groq; needs GROQ_API_KEY in backend/.env
 *   npm run eval:llm -- --llm gemini       # or gemini / openai
 *   npm run eval:llm -- --tpm 6000         # tokens-per-minute limit used to pace the calls
 *   npm run eval:llm -- --limit 5          # only the first 5 open questions
 *
 * One call per question, with the app's default retrieval, prompt and citation check. Every answer
 * is saved at once to eval/results/llm-<provider>.json. The run stops at the first provider error
 * (quota included); running it again continues with the open questions. Metrics are written only
 * when all questions are answered.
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
      supported_statements: boot(answered.flatMap((r) => r.statements.map((s) => s.supported === true))),
    };
  };
  return { llm_alone: summary((r) => r.refused), with_app_gates: summary((r) => r.refused || r.gatedByApp) };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
  const name = opt('--llm', 'groq');
  const tpm = Number(opt('--tpm', 6000));
  const limit = Number(opt('--limit', Infinity));
  const llm = getLLMProvider(name);
  if (llm.name !== name || name === 'extractive') {
    console.error(`No key for "${name}": set ${name.toUpperCase()}_API_KEY in backend/.env, then run this again.`);
    process.exit(2);
  }
  const model = config[name].model;
  const out = opt('--out', path.join(__dirname, 'results', `llm-${name}.json`));

  const { spec, sources } = await loadDataset();
  const chunks = await buildChunks(sources);
  const index = new BM25Index(chunks.map((c) => c.text));
  const saved = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null;
  if (saved && saved.model !== model) throw new Error(`${out} holds answers of ${saved.model}; use --out for ${model}`);
  const rows = saved?.rows || [];
  const done = new Set(rows.map((r) => r.id));
  const open = spec.cases.filter((c) => !done.has(c.id)).slice(0, limit);
  console.log(`${name} ${model}: ${done.size} of ${spec.cases.length} answered before, ${open.length} to ask now`);

  const save = (stopped) => {
    const complete = rows.length === spec.cases.length;
    fs.writeFileSync(out, JSON.stringify({
      model, dataset: 'public-docs-qa.json (development set)', retrieval: 'bm25, top 5', questions: spec.cases.length, answered: rows.length, complete,
      ...(stopped ? { stopped } : {}), metrics: complete ? llmMetrics(rows) : null, rows,
    }, null, 2) + '\n');
    return complete;
  };

  let stopped = null;
  for (const [i, c] of open.entries()) {
    const ranked = rankBm25(c.question, index, TOP_K).map((r) => ({ ...chunks[r.index], score: r.score }));
    let res;
    try {
      // Refusal gates off, so the LLM's own refusals are measured; the gates are applied to the saved rows.
      res = await generateGroundedAnswer({ question: c.question, chunks: ranked, llm, threshold: -Infinity, docNameOf: (ch) => ch.docId });
    } catch (err) {
      stopped = `${err.llmStatus === 429 ? 'quota or rate limit' : 'provider error'}: ${String(err.message).slice(0, 200)}`;
      break;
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
    console.log(`  ${rows.length}/${spec.cases.length} ${c.id} ${res.refused ? 'refused' : res.citationCheck.status}`);
    if (res.usage && i < open.length - 1) {
      const tokens = res.usage.promptChars / 4 + MAX_OUTPUT_TOKENS;
      await new Promise((r) => setTimeout(r, (tokens / tpm) * 60_000));
    }
  }

  const complete = save(stopped);
  if (stopped) console.log(`STOPPED (${stopped})`);
  if (!complete) {
    console.log(`Incomplete: ${rows.length} of ${spec.cases.length}. No metrics reported. Run the same command again to continue.`);
    process.exit(stopped ? 1 : 0);
  }
  console.log(JSON.stringify(llmMetrics(rows), null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
