/**
 * Writes the tables of docs/REAL_DATA_EVAL.md from the result files, so no number is typed by hand.
 *
 *   node eval/cuad/report.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCuad, squash } from './cuad.js';
import { rate, resultPath, TARGETS } from './run.js';

const DOC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'docs', 'REAL_DATA_EVAL.md');
const read = (split) => JSON.parse(fs.readFileSync(resultPath(split), 'utf8'));
const pct = (x) => (x * 100).toFixed(1);
const cell = (m) => (m.n ? `${m.k}/${m.n} = ${pct(m.rate)}% [${m.ci95.map(pct).join('–')}]` : '–');
const verdict = (m, target) => (m.rate >= target ? 'PASS' : 'FAIL');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const NAMES = { 'per-contract': 'one contract', shared: 'all 20 contracts' };
const [dev, final, final2, final3, final4] = ['dev', 'final', 'final2', 'final3', 'final4'].map(read);
const cuad = loadCuad();

function targets(result, run) {
  return table(['Searched in', 'Measure', 'Target', 'Result [95% interval]', 'Interval by contract', ''], Object.entries(result.settings).flatMap(([s, runs]) => {
    const m = runs[run].metrics;
    return [['Right passage in top 5', m.hit_at_5, TARGETS.hit_at_5], ['Absent clause refused', m.absent_refused, TARGETS.absent_refused]].map(([name, x, t]) =>
      [NAMES[s], name, `${t * 100}%`, cell(x), `${x.ci95ByContract.map(pct).join('–')}`, `**${verdict(x, t)}**`]);
  }));
}

function compare(result) {
  return table(['Searched in', 'Retriever', 'Top 5', 'Top 1', 'Absent refused', 'Answerable wrongly refused'], Object.entries(result.settings).flatMap(([s, runs]) =>
    Object.entries(runs).map(([run, { metrics: m }]) => [NAMES[s], run, cell(m.hit_at_5), cell(m.hit_at_1), cell(m.absent_refused), cell(m.answerable_refused)])));
}

function clauses(result, run) {
  const groups = [...Map.groupBy(result.settings['per-contract'][run].rows, (r) => r.clause)].sort(([a], [b]) => (a < b ? -1 : 1));
  return table(['Clause type', 'Right passage in top 5', 'Answerable wrongly refused', 'Absent refused'], groups.map(([clause, rows]) => {
    const ans = rows.filter((r) => r.answerable);
    return [clause, cell(rate(ans.map((r) => r.rank !== null))), ans.length ? `${ans.filter((r) => r.refused).length}/${ans.length}` : '–', cell(rate(rows.filter((r) => !r.answerable).map((r) => r.refused)))];
  }));
}

/** Passage missed (deepest first, or longest contract if the depth is unknown), then absent clause answered, then wrong refusal. */
function worst(result, run) {
  const rows = result.settings['per-contract'][run].rows;
  const misses = rows.filter((r) => r.answerable && r.rank === null).sort((a, b) => (b.depth ?? 0) - (a.depth ?? 0) || b.contractChunks - a.contractChunks);
  const answered = rows.filter((r) => !r.answerable && !r.refused).sort((a, b) => b.topScore - a.topScore);
  const refused = rows.filter((r) => r.answerable && r.rank !== null && r.refused).sort((a, b) => a.topScore - b.topScore);
  const list = [...misses.slice(0, 10 - Math.min(answered.length, 5)), ...answered.slice(0, 5), ...refused].slice(0, 10);
  return table(['#', 'Contract', 'Clause type', 'What went wrong', 'What the lawyers marked'], list.map((r, i) => {
    const title = r.id.slice(0, r.id.lastIndexOf('__'));
    const label = cuad.get(title).labels.get(r.clause).spans[0];
    const text = label ? squash(label.text).replace(/\|/g, '/') : '';
    const what = !r.answerable ? `Absent, but the app answered (score ${r.topScore})`
      : r.rank === null ? `Right passage not in top 5 (${r.depth ? `rank ${r.depth} of` : 'contract has'} ${r.contractChunks} chunks)`
        : `Passage found at rank ${r.rank}, but refused (score ${r.topScore})`;
    return [i + 1, title.replace(/_/g, '\\_').slice(0, 60), r.clause, what, text ? `"${text.slice(0, 130)}${text.length > 130 ? '…' : ''}"` : 'nothing (clause absent)'];
  }));
}

function everyday(result) {
  const m = result.settings['per-contract'].clause.metrics;
  const other = result.questions.other_taken_for_clause;
  const row = (name, x, target, ok) => [name, target, cell(x), `**${ok ? 'PASS' : 'FAIL'}**`];
  return table(['Measure (one contract)', 'Target', 'Result [95% interval]', ''], [
    row('Right passage in top 5', m.hit_at_5, 'at least 85%', m.hit_at_5.rate >= result.targets.hit_at_5),
    row('Absent clause refused', m.absent_refused, 'at least 75%', m.absent_refused.rate >= result.targets.absent_refused),
    row('Question on none of the 41 types wrongly sent to clause search', other, 'at most 10%', other.rate <= result.targets.other_taken_for_clause),
    ...(result.targets.answerable_refused ? [row('Answerable question wrongly refused', m.answerable_refused, 'at most 15%', m.answerable_refused.rate <= result.targets.answerable_refused)] : []),
  ]);
}

const blocks = {
  FINAL4_TARGETS: everyday(final4),
  FINAL4_COMPARE: `${compare(final4).replaceAll('all 20 contracts', 'all 40 contracts')}\n\nQuestions sent to the right clause type first: ${cell(final4.questions.right_type)}. Not sent to clause search: ${cell(final4.questions.sent_to_keyword_search)}, most of them as "unsure" (${cell(final4.questions.unsure)}). Of the questions about none of the types, ${cell(final4.questions.other_unsure)} were unsure.`,
  FINAL3_TARGETS: everyday(final3),
  FINAL3_COMPARE: `${compare(final3)}\n\nQuestions sent to the right clause type first: ${cell(final3.questions.right_type)}. Sent to keyword search: ${cell(final3.questions.sent_to_keyword_search)}.`,
  FINAL2_TARGETS: targets(final2, 'clause'),
  FINAL2_COMPARE: compare(final2),
  FINAL_TARGETS: `${targets(final, dev.chosen)}\n\nAnswerable questions wrongly refused (one contract): ${cell(final.settings['per-contract'][dev.chosen].metrics.answerable_refused)}.`,
  DEV: `${compare(dev)}\n\nChosen: **${dev.chosen}**. Exact McNemar test of its top-5 result against bm25: p = ${dev.chosenVsOthers.bm25.pValue.toFixed(2)}.`,
  CITES: `Answered and cited a passage holding the lawyers' label (one contract): clause ${cell(final2.settings['per-contract'].clause.metrics.answered_and_cites_label)}, bm25 ${cell(final2.settings['per-contract'].bm25.metrics.answered_and_cites_label)}.`,
  SHORT: `Contracts of more than 5 chunks only: ${cell(final2.settings['per-contract'].clause.metrics.hit_at_5_contracts_over_5_chunks)}.`,
  FINAL2_CLAUSES: clauses(final2, 'clause'),
  FINAL2_WORST: worst(final2, 'clause'),
  FINAL_CLAUSES: clauses(final, dev.chosen),
  FINAL_WORST: worst(final, dev.chosen),
};
let doc = fs.readFileSync(DOC, 'utf8');
for (const [name, text] of Object.entries(blocks)) {
  const re = new RegExp(`(<!-- ${name} -->)[\\s\\S]*?(<!-- /${name} -->)`);
  if (!re.test(doc)) throw new Error(`${DOC}: block ${name} is missing`);
  doc = doc.replace(re, (_, a, b) => `${a}\n${text}\n${b}`);
}
fs.writeFileSync(DOC, doc);
console.log(`wrote ${DOC}`);
