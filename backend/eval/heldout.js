/**
 * Held-out check: questions on 4 documents that were never used for development, asked once with the
 * app's default retrieval (BM25, top 5) and refusal gates, answers from the no-LLM provider.
 *
 *   node eval/heldout.js            # npm run eval:heldout → eval/results/heldout-qa.json
 *   node eval/heldout.js --check    # re-run and fail if the result differs from the committed file
 *
 * Two indexes, both fixed before the first run:
 *   heldout-only   the 4 held-out documents (primary result)
 *   all-9          held-out and development documents together (harder: more passages to confuse)
 *
 * The questions were written by an AI model and committed before this script was run. Once a result
 * file exists the script does not overwrite it: a set that is scored again after a change is no
 * longer held out. A run after a change goes to a separate file with --out and is marked "second look";
 * only eval/results/heldout-qa.json is the held-out result.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runEval, CORPUS_DIR, HELDOUT_DIR } from './eval.js';
import { clopperPearson } from './lib/stats.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const HELDOUT_PATH = path.join(__dirname, 'datasets', 'heldout-qa.json');
export const HELDOUT_RESULTS = path.join(__dirname, 'results', 'heldout-qa.json');

const rate = (xs) => {
  const k = xs.filter(Boolean).length;
  return { k, n: xs.length, rate: Number((k / xs.length).toFixed(4)), ci95: clopperPearson(k, xs.length) };
};

export async function runHeldout() {
  const indexes = {};
  for (const [name, corpusDirs] of [['heldout-only', [HELDOUT_DIR]], ['all-9', [HELDOUT_DIR, CORPUS_DIR]]]) {
    const r = await runEval({ embedders: [], datasetPath: HELDOUT_PATH, corpusDirs });
    const { minCoverage } = r.runs[0].withCoverageGate;
    // The app refuses when either gate fires, so the coverage gate is applied here as in the app.
    const rows = r.rowsByRun.bm25.map((q) => (q.coverage < minCoverage ? { ...q, refused: true, correct: !q.answerable } : q));
    const ans = rows.filter((q) => q.answerable);
    const un = rows.filter((q) => !q.answerable);
    indexes[name] = {
      chunks: r.config.chunking.chunks,
      evidenceInNoChunk: r.unreachableEvidence,
      hit_at_1: rate(ans.map((q) => q.rank === 1)),
      hit_at_3: rate(ans.map((q) => q.rank !== null && q.rank <= 3)),
      hit_at_5: rate(ans.map((q) => q.rank !== null && q.rank <= 5)),
      answer_accuracy: rate(ans.map((q) => q.correct)),
      refusal_accuracy: rate(un.map((q) => q.correct)),
      overall_accuracy: rate(rows.map((q) => q.correct)),
      perQuestion: rows.map(({ id, rank, refused, correct }) => ({ id, rank, refused, correct })),
    };
  }
  return {
    dataset: 'heldout-qa.json: written by an AI model, committed before the first run',
    retrieval: 'bm25 (app default), top 5',
    llm: 'extractive (no LLM)',
    ci: '95% Clopper-Pearson',
    indexes,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const out = args.includes('--out') ? path.resolve(args[args.indexOf('--out') + 1]) : HELDOUT_RESULTS;
  const check = args.includes('--check');
  if (!check && fs.existsSync(out)) {
    console.error(`${out} exists. The held-out set is scored once; use --check to verify it or --out for a later version.`);
    process.exit(1);
  }
  const look = out === HELDOUT_RESULTS ? 'first and only held-out run' : 'SECOND LOOK after a change to the app: not a held-out result';
  const text = JSON.stringify({ look, ...(await runHeldout()) }, null, 2) + '\n';
  if (check) {
    const same = fs.readFileSync(out, 'utf8').replace(/\r/g, '') === text;
    console.log(same ? 'CHECK OK' : 'CHECK FAILED: results differ');
    process.exit(same ? 0 : 1);
  }
  fs.writeFileSync(out, text);
  for (const [name, m] of Object.entries(JSON.parse(text).indexes)) {
    console.log(`${name} (${m.chunks} chunks)`);
    for (const [k, v] of Object.entries(m)) {
      if (v?.n) console.log(`  ${k.padEnd(17)} ${v.k}/${v.n} = ${(v.rate * 100).toFixed(1)}%  [${v.ci95.map((x) => (x * 100).toFixed(1)).join(', ')}]`);
    }
  }
}
