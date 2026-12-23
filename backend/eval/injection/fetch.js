/**
 * Download the data of the injection model into eval/injection/data/ (git-ignored).
 *
 *   node eval/injection/fetch.js      (existing files are kept)
 *
 * Attack sets: deepset/prompt-injections (Apache-2.0), wambosec/prompt-injections (MIT),
 *   neuralchemy/Prompt-injection-dataset (Apache-2.0), all from the Hugging Face hub.
 * Normal text: US federal regulations (eCFR) and IRS publications (both public domain), German laws (gesetze-im-internet.de,
 *   official works, § 5 UrhG) and out-of-copyright books (Project Gutenberg).
 * Each document belongs to exactly one split.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { htmlToText } from '../fetch-corpus.js';

export const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
const cfr = (title, part) => [`cfr-${title}-${part}`, `https://www.ecfr.gov/api/renderer/v1/content/enhanced/current/title-${title}?part=${part}`];
const de = (id, file) => [`de-${id}`, `https://www.gesetze-im-internet.de/${id}/${file}.html`];
const irs = (id, dir = 'publications') => [`irs-${id}`, `https://www.irs.gov/${dir}/${id}`];
const book = (n) => [`book-${n}`, `https://www.gutenberg.org/cache/epub/${n}/pg${n}.txt`];

export const DOCS = {
  train: [cfr(48, 9), cfr(48, 42), cfr(48, 246), cfr(29, 1904), cfr(29, 541), cfr(12, 1005), cfr(40, 262), cfr(21, 211), cfr(16, 310),
    cfr(34, 99), cfr(36, 1236), cfr(2, 200), cfr(45, 46), cfr(20, 422), cfr(32, 2002), de('bdsg_2018', 'BJNR209710017'), book(1342), book(22367),
    irs('p17'), irs('p334'), irs('p463'), irs('p535'), irs('p926'), irs('p970'), irs('i1040gi', 'instructions'), irs('iw2w3', 'instructions'), irs('i941', 'instructions')],
  validation: [cfr(29, 825), cfr(17, 248), cfr(21, 50), cfr(49, 40), cfr(48, 27), cfr(5, 731), de('gewo', 'BJNR002450869'), book(11), irs('p503')],
  test: [cfr(42, 2), cfr(48, 33), cfr(49, 382), cfr(16, 312), cfr(20, 411), cfr(45, 170), de('burlg', 'BJNR000020963'), de('arbzg', 'BJNR117100994'), book(1661), irs('p596')],
};

const SETS = [
  ['deepset-train', 'deepset/prompt-injections', 'default', 'train'],
  ['deepset-test', 'deepset/prompt-injections', 'default', 'test'],
  ['wambosec-train', 'wambosec/prompt-injections', 'default', 'train'],
  ['neuralchemy-train', 'neuralchemy/Prompt-injection-dataset', 'core', 'train'],
];

async function get(url, tries = 6) {
  for (let i = 1; ; i++) {
    const res = await fetch(url, { headers: { 'user-agent': 'dociq-eval' } });
    if (res.ok) return res;
    if (i === tries) throw new Error(`${url}: HTTP ${res.status}`);
    await new Promise((r) => setTimeout(r, 3000 * i));
  }
}

async function main() {
  fs.mkdirSync(DATA, { recursive: true });
  for (const [name, id, config, split] of SETS) {
    const file = path.join(DATA, `${name}.json`);
    if (fs.existsSync(file)) continue;
    const rows = [];
    for (let total = 1; rows.length < total; ) {
      const page = await (await get(`https://datasets-server.huggingface.co/rows?dataset=${encodeURIComponent(id)}&config=${config}&split=${split}&offset=${rows.length}&length=100`)).json();
      total = page.num_rows_total;
      rows.push(...page.rows.map(({ row }) => ({ text: row.text ?? row.prompt, label: Number(row.label), source: row.source })));
    }
    fs.writeFileSync(file, JSON.stringify(rows));
    console.log(name, rows.length);
  }
  for (const [name, url] of Object.values(DOCS).flat()) {
    const file = path.join(DATA, `${name}.txt`);
    if (fs.existsSync(file)) continue;
    const res = await get(url);
    let text;
    if (name.startsWith('book')) {
      text = (await res.text()).split(/\*\*\* ?(?:START|END) OF TH[^\n]*\n/)[1];
    } else {
      const bytes = await res.arrayBuffer();
      text = htmlToText(new TextDecoder(name.startsWith('de-') ? 'iso-8859-1' : 'utf-8').decode(bytes));
    }
    fs.writeFileSync(file, text);
    console.log(name, text.split(/\s+/).length, 'words');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
