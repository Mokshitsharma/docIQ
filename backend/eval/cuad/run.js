/**
 * docIQ on real contracts: CUAD v1, questions and truth from the lawyers' labels.
 *
 *   node eval/cuad/run.js dev                  # compare BM25, vector and hybrid; writes results/cuad-dev.json
 *   node eval/cuad/run.js final                # the retriever chosen on dev, scored once → results/cuad-final.json
 *   node eval/cuad/run.js <dev|final> --check  # re-run and fail if the result differs from the committed file
 *   node eval/cuad/run.js dev2                 # the improved version (clause strategy) on the dev contracts
 *   node eval/cuad/run.js final2               # ... on 20 new contracts, scored once → results/cuad-final2.json
 *   node eval/cuad/run.js final3               # everyday wording on 20 more contracts, scored once (everyday/PLAN.md)
 *   node eval/cuad/run.js final4               # the same on 40 more contracts, for the fallback (everyday/PLAN4.md)
 *   --embedders local,minilm                   # dev only; minilm downloads a model from huggingface.co
 *
 * Fixed before the first run:
 * - Settings. per-contract (primary): one index per contract, because the labels say what one contract
 *   contains. shared (harder): all 20 contracts of the split in one index, and the question names the
 *   contract by its labelled document name and parties.
 * - Right passage: a retrieved chunk that contains one complete labelled span at its labelled position.
 *   A label cut by a chunk border counts as a miss.
 * - Refusal: the app's own (confidence gate, coverage gate, no-LLM answer provider), app defaults.
 * - Choice: highest hit@5 per contract on dev; ties: more absent questions refused, then the order below.
 * - Targets: hit@5 >= 85%, absent-clause questions refused >= 75%.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRetrievers, MIN_COVERAGE } from '../eval.js';
import { clopperPearson, mcnemarExact, quantile } from '../lib/stats.js';
import { firstRelevantRank, mulberry32 } from '../lib/metrics.js';
import { LocalEmbeddingProvider } from '../../src/services/embedding/local.js';
import { MiniLMEmbeddingProvider } from '../../src/services/embedding/minilm.js';
import { getLLMProvider } from '../../src/services/llm/index.js';
import { MemoryVectorStore } from '../../src/services/retrieval/vectorStore.js';
import { BM25Index } from '../../src/services/retrieval/bm25.js';
import { rankClause, buildClauseIndex, loadClauseModel, matchClause, readClauseModel, unsureMatch } from '../../src/services/retrieval/clauseModel.js';
import { readQuestionModel } from '../../src/services/retrieval/questionModel.js';
import { keywordSigns, rankBm25, rankRrf } from '../../src/services/retrieval/retriever.js';
import { generateGroundedAnswer } from '../../src/services/query/answerer.js';
import { loadCuad, chunkContract, labelPosition, labelShare, squash, CLAUSE_MODEL_V2_PATH, CLAUSE_MODEL_V3_PATH, QUESTION_MODEL_V3_PATH, SPLIT_PATH, SPLIT2_PATH, SPLIT3_PATH, SPLIT4_PATH } from './cuad.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const resultPath = (split) => path.join(__dirname, '..', 'results', `cuad-${split}.json`);
export const TARGETS = { hit_at_5: 0.85, absent_refused: 0.75 };
const THRESHOLD = 0.15; // app default, as in eval.js
const SETTINGS = ['per-contract', 'shared'];

export const rate = (xs) => {
  const k = xs.filter(Boolean).length;
  return { k, n: xs.length, rate: xs.length ? Number((k / xs.length).toFixed(4)) : null, ci95: clopperPearson(k, xs.length) };
};

/** 95% interval that resamples whole contracts: questions on one contract are not independent. */
function contractBootstrap(rows, ok) {
  const groups = [...Map.groupBy(rows, (r) => r.contract).values()].map((g) => [g.filter(ok).length, g.length]);
  const rng = mulberry32(1234);
  const stats = Array.from({ length: 10000 }, () => {
    let k = 0;
    let n = 0;
    for (let i = 0; i < groups.length; i++) {
      const g = groups[Math.floor(rng() * groups.length)];
      k += g[0];
      n += g[1];
    }
    return k / n;
  }).sort((a, b) => a - b);
  return [0.025, 0.975].map((q) => Number(quantile(stats, q).toFixed(4)));
}

/** "In the <document name> between <A> and <B>: <question>", all from the lawyers' labels. */
export function sharedQuestion(contract, question) {
  const spans = (clause) => contract.labels.get(clause).spans.map((s) => squash(s.text));
  const parties = [...new Set(spans('Parties'))].filter((p) => !/\bpart(y|ies)\b/i.test(p)).sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  const two = parties.filter((p, i) => !parties.slice(0, i).some((q) => q.toLowerCase().includes(p.toLowerCase()))).slice(0, 2);
  return `In the ${spans('Document Name')[0]}${two.length ? ` between ${two.join(' and ')}` : ''}: ${question}`;
}

const readSplit = (split) => JSON.parse(fs.readFileSync({ final2: SPLIT2_PATH, final3: SPLIT3_PATH, final4: SPLIT4_PATH }[split] || SPLIT_PATH, 'utf8'))[split.replace('dev2', 'dev')];

/**
 * The models a split is scored with: final4 the app's, final3 version 3, dev2 and final2 version 2, which knew the official
 * wording only. Before version 4 the clause score alone could refuse, and only clause scores told what a contract is.
 */
function clauseSetup(split) {
  if (split === 'final4') return { model: loadClauseModel(), everyday: true, fallback: true };
  if (split === 'final3') return { model: { ...readClauseModel(CLAUSE_MODEL_V3_PATH), contractsByOpening: false }, everyday: true, questions: readQuestionModel(QUESTION_MODEL_V3_PATH) };
  return split.endsWith('2') ? { model: { ...readClauseModel(CLAUSE_MODEL_V2_PATH), contractsByOpening: false }, everyday: false, contractsOnly: false } : null;
}

const everydayQuestions = (split) => JSON.parse(fs.readFileSync(path.join(__dirname, 'everyday', `questions-${split}.json`), 'utf8'));
const isEveryday = (split) => ['final3', 'final4'].includes(split);

export function loadQuestions(cuad, split, setting) {
  const s = readSplit(split);
  const everyday = isEveryday(split) ? everydayQuestions(split).types : null;
  const pick = mulberry32(1234);
  return [...s.answerable, ...s.absent].map((id) => {
    const at = id.lastIndexOf('__');
    const contract = cuad.get(id.slice(0, at));
    const clause = id.slice(at + 2);
    const { question: official, spans } = contract.labels.get(clause);
    const question = everyday ? everyday[clause][Math.floor(pick() * everyday[clause].length)] : official;
    return {
      id, clause, contract, spans,
      answerable: spans.length > 0,
      question: setting === 'shared' ? sharedQuestion(contract, question) : question,
      positions: spans.map((sp) => labelPosition(contract, sp)),
    };
  });
}

/** One index with the app's retrievers. fullRanking: every chunk in order, to see how deep a miss lies. */
async function buildIndex(chunks, embedders, clauseModel) {
  const bm25 = new BM25Index(chunks.map((c) => c.text));
  const all = chunks.length;
  const { bm25: keyword } = makeRetrievers(chunks, bm25, null);
  const runs = { bm25: { top5: (q) => keyword.run(q), fullRanking: (q) => rankBm25(q, bm25, all).map((r) => r.index) } };
  const clauses = clauseModel ? buildClauseIndex(chunks, clauseModel.model) : null;
  const byClause = (q, k) => rankClause(q, clauses, k, clauseModel.model, clauseModel);
  if (clauses) {
    runs.clause = {
      // As in retriever.js.
      top5: async (q) => {
        const found = byClause(q, 5)?.map((r) => ({ chunk: { ...chunks[r.index], clause: r.clause }, score: r.score }));
        if (!clauseModel.fallback) return found ?? keyword.run(q);
        const kw = await keyword.run(q);
        if (!found) return unsureMatch(q, clauseModel.model, clauseModel) ? kw.map((r) => ({ ...r, chunk: { ...r.chunk, unsure: true } })) : kw;
        const words = keywordSigns(q, kw.map((r) => ({ ...r.chunk, score: r.score })));
        return found[0].chunk.clause.present ? found : found.map((r) => ({ ...r, chunk: { ...r.chunk, clause: { ...r.chunk.clause, words } } }));
      },
      fullRanking: (q) => (byClause(q, all) ?? rankBm25(q, bm25, all)).map((r) => r.index),
    };
  }
  for (const [name, embedder] of Object.entries(embedders)) {
    const vectors = await embedder.embed(chunks.map((c) => c.text));
    const store = new MemoryVectorStore();
    await store.upsert(chunks.map((_, i) => ({ id: String(i), vector: vectors[i], metadata: {} })));
    const rs = makeRetrievers(chunks, bm25, store);
    const vec = async (q) => (await embedder.embed([q]))[0];
    const byVector = async (q) => (await store.query(await vec(q), { topK: all })).map((h) => Number(h.id));
    runs[`vector:${name}`] = { top5: async (q) => rs.vector.run(q, await vec(q)), fullRanking: byVector };
    runs[`hybrid:${name}`] = { top5: async (q) => rs.hybrid.run(q, await vec(q)), fullRanking: null }; // ranks 20 candidates only
    runs[`hybrid-rrf:${name}`] = {
      top5: async (q) => rs['hybrid-rrf'].run(q, await vec(q)),
      fullRanking: async (q) => rankRrf(q, bm25, await byVector(q), all).map((r) => r.index),
    };
  }
  return { chunks, runs };
}

async function askOne(q, index, run, llm, clauseModel) {
  const ranked = await index.runs[run].top5(q.question);
  const share = (c) => labelShare(c, q.contract.title, q.positions);
  const out = await generateGroundedAnswer({
    question: q.question,
    chunks: ranked.map((r) => ({ ...r.chunk, score: r.score })),
    llm, threshold: THRESHOLD, minCoverage: MIN_COVERAGE, docNameOf: (c) => c.docId, clauseModel: clauseModel?.model,
  });
  const row = { id: q.id, contract: q.contract.title, clause: q.clause, answerable: q.answerable, refused: out.refused, gated: out.gated, coverage: out.coverage, topScore: out.confidence };
  if (!q.answerable) return row;
  if (clauseModel?.everyday) row.question = q.question;
  if (clauseModel) row.citesLabel = out.citations.some((c) => share(c.chunk) === 1);
  const full = index.runs[run].fullRanking;
  const depth = full ? firstRelevantRank((await full(q.question)).map((i) => share(index.chunks[i]) === 1)) : null;
  return {
    ...row,
    rank: firstRelevantRank(ranked.map((r) => share(r.chunk) === 1)),
    halfLabelInTop5: ranked.some((r) => share(r.chunk) >= 0.5),
    labelCut: !index.chunks.some((c) => share(c) === 1),
    depth,
    contractChunks: index.chunks.filter((c) => c.docId === q.contract.title).length,
  };
}

export function summarize(rows) {
  const ans = rows.filter((r) => r.answerable);
  const absent = rows.filter((r) => !r.answerable);
  const hit = (r) => r.rank !== null;
  return {
    hit_at_1: rate(ans.map((r) => r.rank === 1)),
    hit_at_3: rate(ans.map((r) => hit(r) && r.rank <= 3)),
    hit_at_5: { ...rate(ans.map(hit)), ci95ByContract: contractBootstrap(ans, hit) },
    absent_refused: { ...rate(absent.map((r) => r.refused)), ci95ByContract: contractBootstrap(absent, (r) => r.refused) },
    answerable_refused: rate(ans.map((r) => r.refused)),
    hit_at_5_half_label: rate(ans.map((r) => r.halfLabelInTop5)),
    hit_at_5_contracts_over_5_chunks: rate(ans.filter((r) => r.contractChunks > 5).map(hit)),
    ...(ans[0].citesLabel === undefined ? {} : { answered_and_cites_label: rate(ans.map((r) => r.citesLabel)) }),
    labels_cut_by_chunk_borders: ans.filter((r) => r.labelCut).length,
  };
}

export async function runSplit(split, { embedders = {}, only = null, clauseModel = null } = {}) {
  const cuad = loadCuad();
  const { contracts } = readSplit(split);
  const llm = getLLMProvider('extractive');
  const perContract = new Map();
  for (const t of contracts) perContract.set(t, await chunkContract(cuad.get(t)));
  const settings = {};
  for (const setting of SETTINGS) {
    const indexes = new Map();
    if (setting === 'shared') {
      const one = await buildIndex([...perContract.values()].flat(), embedders, clauseModel);
      for (const t of contracts) indexes.set(t, one);
    } else {
      for (const [t, chunks] of perContract) indexes.set(t, await buildIndex(chunks, embedders, clauseModel));
    }
    const questions = loadQuestions(cuad, split, setting);
    settings[setting] = {};
    for (const run of only ? [only].flat() : Object.keys(indexes.get(contracts[0]).runs)) {
      const rows = [];
      for (const q of questions) rows.push(await askOne(q, indexes.get(q.contract.title), run, llm, clauseModel));
      settings[setting][run] = { metrics: summarize(rows), rows: rows.map(({ contract: _c, ...r }) => r) };
    }
  }
  return {
    dataset: `CUAD v1, ${split}: ${contracts.length} contracts`,
    chunks: [...perContract.values()].flat().length,
    contractsWithAtMost5Chunks: [...perContract.values()].filter((c) => c.length <= 5).length,
    config: { chunkSize: 800, chunkOverlap: 100, topK: 5, confidenceThreshold: THRESHOLD, minQueryCoverage: MIN_COVERAGE, answers: 'extractive (no LLM)' },
    ci: 'ci95: Clopper-Pearson; ci95ByContract: bootstrap over contracts, 10,000 resamples, seed 1234',
    targets: TARGETS,
    settings,
  };
}

/** The rule fixed before the first dev run. */
export function choose(dev) {
  const runs = Object.entries(dev.settings['per-contract']);
  return runs.reduce((best, r) => {
    const [a, b] = [r[1].metrics, best[1].metrics];
    return a.hit_at_5.k > b.hit_at_5.k || (a.hit_at_5.k === b.hit_at_5.k && a.absent_refused.k > b.absent_refused.k) ? r : best;
  })[0];
}

function print(result) {
  const f = (m) => `${m.k}/${m.n} ${(m.rate * 100).toFixed(1)}% [${m.ci95.map((x) => (x * 100).toFixed(1)).join(', ')}]`;
  for (const [setting, runs] of Object.entries(result.settings)) {
    console.log(`\n${setting}`);
    for (const [run, { metrics: m }] of Object.entries(runs)) {
      console.log(`  ${run.padEnd(18)} hit@5 ${f(m.hit_at_5)}   absent refused ${f(m.absent_refused)}   answerable refused ${f(m.answerable_refused)}`);
    }
  }
}

/** JSON with one line per question, to keep the committed file small and its diffs readable. */
function format(result) {
  const lines = [];
  const json = JSON.stringify(result, (key, v) => (key === 'rows' ? v.map((r) => `@${lines.push(JSON.stringify(r)) - 1}@`) : v), 1);
  return json.replace(/"@(\d+)@"/g, (_, i) => lines[i]) + '\n';
}

async function main() {
  const [split, ...args] = process.argv.slice(2);
  if (!['dev', 'final', 'dev2', 'final2', 'final3', 'final4'].includes(split)) throw new Error('usage: node eval/cuad/run.js <dev|final|dev2|final2|final3|final4> [--check] [--embedders local,minilm]');
  const out = resultPath(split);
  const check = args.includes('--check');
  if (split.startsWith('final') && !check && fs.existsSync(out)) throw new Error(`${out} exists. A final set is scored once; use --check to verify it.`);
  const make = { local: () => new LocalEmbeddingProvider(384), minilm: () => new MiniLMEmbeddingProvider() };
  let names = args.includes('--embedders') ? args[args.indexOf('--embedders') + 1].split(',') : ['local'];
  let only = null;
  if (split === 'final') {
    only = JSON.parse(fs.readFileSync(resultPath('dev'), 'utf8')).chosen;
    names = [only.split(':')[1] || 'local'];
  }
  const clauseModel = clauseSetup(split);
  if (clauseModel) {
    // The improved version, the app default and the retriever chosen for "final", on the same questions.
    only = split === 'final2' ? ['clause', 'bm25', JSON.parse(fs.readFileSync(resultPath('dev'), 'utf8')).chosen] : ['clause', 'bm25'];
    names = only.map((r) => r.split(':')[1]).filter(Boolean);
  }
  const result = await runSplit(split, { embedders: Object.fromEntries(names.map((n) => [n, make[n]()])), only, clauseModel });
  if (split === 'dev') {
    result.chosen = choose(result);
    const hits = (run) => result.settings['per-contract'][run].rows.filter((r) => r.answerable).map((r) => r.rank !== null);
    result.chosenVsOthers = Object.fromEntries(
      Object.keys(result.settings['per-contract']).filter((r) => r !== result.chosen).map((r) => [r, mcnemarExact(hits(result.chosen), hits(r))])
    );
  }
  if (isEveryday(split)) {
    const typeOf = (q) => { const m = matchClause(q, clauseModel.model, clauseModel); return m && clauseModel.model.clauses[m.index].name; };
    const { other, writtenBy } = everydayQuestions(split);
    const asked = loadQuestions(loadCuad(), split, 'per-contract');
    result.targets = { ...TARGETS, other_taken_for_clause: 0.1, ...(split === 'final4' ? { answerable_refused: 0.15 } : {}) };
    result.questions = {
      writtenBy,
      right_type: rate(asked.map((q) => typeOf(q.question) === q.clause)),
      sent_to_keyword_search: rate(asked.map((q) => typeOf(q.question) === null)),
      ...(clauseModel.fallback ? { unsure: rate(asked.map((q) => unsureMatch(q.question, clauseModel.model, clauseModel))), other_unsure: rate(other.map((q) => unsureMatch(q, clauseModel.model, clauseModel))) } : {}),
      other_taken_for_clause: rate(other.map((q) => typeOf(q) !== null)),
      wrong: asked.filter((q) => typeOf(q.question) !== q.clause).map((q) => ({ question: q.question, clause: q.clause, taken_for: typeOf(q.question) })),
      other_wrong: other.filter((q) => typeOf(q) !== null).map((q) => ({ question: q, taken_for: typeOf(q) })),
    };
    console.log(JSON.stringify(result.questions, null, 1));
  }
  print(result);
  if (result.chosen) console.log(`\nchosen on dev: ${result.chosen}`);
  const text = format(result);
  if (check) {
    const same = fs.readFileSync(out, 'utf8').replace(/\r/g, '') === text;
    console.log(same ? 'CHECK OK' : 'CHECK FAILED: results differ');
    process.exitCode = same ? 0 : 1;
    return;
  }
  fs.writeFileSync(out, text);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
