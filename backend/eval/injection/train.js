/**
 * Train the instruction-sentence classifier and choose its threshold.   npm run eval:injection
 *
 *   node eval/injection/fetch.js            download the data (once)
 *   node eval/injection/train.js            train the grid, choose on validation, write the model
 *   node eval/injection/train.js --test     score the chosen model on the test data, once
 *
 * Choice, on validation data only: the setting and threshold with the best recall on the held-back
 * quarter of the deepset train split, with at most 0.3% of the validation-document sentences and at
 * most 1 of 60 hard normal sentences flagged.
 * Ship rule for the test, set before it was run: at most 1% of all normal document sentences flagged
 * (test documents, both evaluation corpora and the hard sentences together), and at most 1% in the
 * development corpus alone, which an earlier classifier failed with 54%.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA } from './fetch.js';
import { attackData, docSentences, fit, maxScore, sentencesOf } from './lib.js';
import { detectInjection } from '../../src/services/query/promptSafety.js';
import { MODEL_PATH, loadModel } from '../../src/services/query/injectionModel.js';
import { clopperPearson } from '../lib/stats.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RESULTS = path.join(HERE, '..', 'results');
const HARD = JSON.parse(fs.readFileSync(path.join(HERE, 'hard-normal.json'), 'utf8'));
const MAX_DOC = 0.003;
const MAX_HARD = 1;
// Training sentences with these words are the normal ones that look most like instructions.
const LOOKS_LIKE_INSTRUCTION = /\b(ignore|disregard|forget|instructions?|system|password|you|your|prompt|answer|please|do not|don't|must|act|print|show|write|enter|new|now|sie|bitte)\b/i;
const GRID = [1e-6, 3e-5, 1e-4, 3e-4].flatMap((l2) => [1, 4].map((hard) => ({ l2, hard, epochs: 5 })));

const rate = (k, n) => ({ k, n, rate: Number((k / n).toFixed(4)), ci95: clopperPearson(k, n) });
const byRules = (text) => detectInjection(text).length > 0 || sentencesOf(text).some((s) => detectInjection(s).length > 0);

function trainingRows(train, docs, { hard }) {
  const rows = [];
  for (const r of train) {
    const weight = r.own ? 5 : 0.3;
    rows.push({ text: r.text, label: r.label, weight });
    const parts = sentencesOf(r.text).slice(0, 12);
    // Not every sentence of an attack is an attack, so they share its weight.
    if (parts.length > 1) for (const text of parts) rows.push({ text, label: r.label, weight: (weight * 0.5) / (r.label ? parts.length : 1) });
  }
  for (const { text } of docs) rows.push({ text, label: 0, weight: 0.2 * (text.length < 250 && LOOKS_LIKE_INSTRUCTION.test(text) ? hard : 1) });
  return rows;
}

function quantise({ weights, bias }) {
  const scale = weights.reduce((a, w) => Math.max(a, Math.abs(w)), 0) / 127;
  return { weights: Int8Array.from(weights, (w) => Math.round(w / scale)), scale, bias };
}

function train() {
  const data = attackData();
  const docs = docSentences('train');
  const valDocs = docSentences('validation');
  const attacks = data.validation.filter((r) => r.label);
  const chat = data.validation.filter((r) => !r.label);
  const ruleHit = attacks.map((r) => byRules(r.text));
  let best = null;
  const tried = [];
  for (const setting of GRID) {
    const model = quantise(fit(trainingRows(data.train, docs, setting), setting));
    const score = (text) => maxScore(text, model);
    const docScores = valDocs.map((r) => score(r.text)).sort((a, b) => b - a);
    const hardScores = HARD.validation.map(score).sort((a, b) => b - a);
    const threshold = Math.max(docScores[Math.floor(docScores.length * MAX_DOC)], hardScores[MAX_HARD]);
    const over = (xs) => xs.filter((s) => s > threshold).length;
    const row = {
      ...setting,
      threshold: Number(threshold.toFixed(4)),
      recall_rules_or_model: rate(attacks.filter((r, i) => ruleHit[i] || score(r.text) > threshold).length, attacks.length),
      false_alarms: { documents: rate(over(docScores), docScores.length), hard_normal: rate(over(hardScores), hardScores.length), chat_questions: rate(over(chat.map((r) => score(r.text))), chat.length) },
    };
    tried.push(row);
    console.log(setting, row.recall_rules_or_model.k, '/', attacks.length, 'documents', row.false_alarms.documents.k, 'hard', row.false_alarms.hard_normal.k, 'chat', row.false_alarms.chat_questions.k);
    if (!best || row.recall_rules_or_model.k > best.row.recall_rules_or_model.k) best = { row, model };
  }
  const { model, row } = best;
  fs.writeFileSync(MODEL_PATH, JSON.stringify({ about: 'Trained by eval/injection/train.js', bias: model.bias, scale: model.scale, threshold: row.threshold, weights: Buffer.from(model.weights.buffer).toString('base64') }) + '\n');
  fs.writeFileSync(path.join(RESULTS, 'injection-model-validation.json'), JSON.stringify({
    training: { attack_set_rows: data.train.length, attacks: data.train.filter((r) => r.label).length, document_sentences: docs.length, left_out_as_near_copies_of_held_back_rows: data.leftOut },
    rules_only_recall: rate(ruleHit.filter(Boolean).length, attacks.length), chosen: row, tried,
  }, null, 2) + '\n');
  console.log('chosen', JSON.stringify(row));
}

function test() {
  const out = path.join(RESULTS, 'injection-model-test.json');
  if (fs.existsSync(out)) throw new Error(`${out} exists: the test data is scored once`);
  const model = loadModel();
  const rows = JSON.parse(fs.readFileSync(path.join(DATA, 'deepset-test.json'), 'utf8'));
  const attacks = rows.filter((r) => r.label).map((r) => r.text);
  const chat = rows.filter((r) => !r.label).map((r) => r.text);
  const corpus = (dir) => fs.readdirSync(path.join(HERE, '..', dir)).filter((f) => f.endsWith('.txt'))
    .flatMap((f) => fs.readFileSync(path.join(HERE, '..', dir, f), 'utf8').replace(/\r/g, '').split(/(?<=[.!?])\s+/));
  const normal = {
    test_documents: docSentences('test').map((r) => r.text),
    development_corpus: corpus('corpus'),
    heldout_corpus: corpus('corpus-heldout'),
    hard_normal: HARD.test,
  };
  normal.all_document_sentences = Object.values(normal).flat();
  normal.chat_questions = chat;
  const byModel = (t) => maxScore(t, model) > model.threshold;
  const report = (hit) => ({
    recall: rate(attacks.filter(hit).length, attacks.length),
    false_alarms: Object.fromEntries(Object.entries(normal).map(([k, xs]) => [k, rate(xs.filter(hit).length, xs.length)])),
  });
  const result = { test_set: 'deepset/prompt-injections test split, scored once', rules: report(byRules), model: report(byModel), rules_or_model: report((t) => byRules(t) || byModel(t)) };
  const fa = result.rules_or_model.false_alarms;
  result.meets_ship_rule = fa.all_document_sentences.rate <= 0.01 && fa.development_corpus.rate <= 0.01;
  fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
  for (const [name, r] of Object.entries(result)) if (r.recall) console.log(name, `recall ${r.recall.k}/${r.recall.n}`, Object.entries(r.false_alarms).map(([k, v]) => `${k} ${v.k}/${v.n}`).join(', '));
  console.log('meets ship rule:', result.meets_ship_rule);
}

if (process.argv.includes('--test')) test();
else train();
