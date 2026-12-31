/**
 * Everyday wordings of the 41 CUAD clause questions, written by an LLM on Groq. The model gets the clause
 * type's name and official question, never a contract. Nothing is edited afterwards.
 *
 *   node eval/cuad/everyday/write-questions.js train     # openai/gpt-oss-120b → questions-train.json (to build the matcher)
 *   node eval/cuad/everyday/write-questions.js unrelated # openai/gpt-oss-safeguard-20b → questions-unrelated.json (questions that have nothing to do with contracts)
 *   node eval/cuad/everyday/write-questions.js final3    # qwen/qwen3.8-27b → questions-final3.json (the unseen test, see PLAN.md)
 *   node eval/cuad/everyday/write-questions.js train2     # openai/gpt-oss-20b → questions-train2.json (more wordings for the matcher, PLAN4.md)
 *   node eval/cuad/everyday/write-questions.js train3     # openai/gpt-oss-safeguard-20b
 *   node eval/cuad/everyday/write-questions.js train4     # openai/gpt-oss-120b again, asked for a person's situation
 *   node eval/cuad/everyday/write-questions.js topics     # openai/gpt-oss-safeguard-20b → everyday contract topics outside the 41 types, three per request
 *   node eval/cuad/everyday/write-questions.js final4     # qwen/qwen3.8-27b → questions-final4.json (the unseen test, see PLAN4.md)
 *
 * Needs GROQ_API_KEY. A file that exists is never written again.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OWNER = 'a small-business owner with no legal training who has just received the contract';
const SETS = {
  train: { model: 'openai/gpt-oss-120b', perClause: 30, other: 400, who: 'different kinds of people (a shop owner, a founder, a freelancer, a buyer, an office manager, a law student). Mix short and long, formal and casual, yes/no and open questions, and some written like a search query' },
  unrelated: { model: 'openai/gpt-oss-safeguard-20b' },
  train2: { model: 'openai/gpt-oss-20b', perClause: 40, other: 400, who: OWNER, own: true },
  train3: { model: 'openai/gpt-oss-safeguard-20b', perClause: 40, other: 400, who: 'ordinary people without legal training: a contractor, a supplier, a franchise owner, a software buyer, a musician, an assistant', own: true },
  train4: { model: 'openai/gpt-oss-120b', perClause: 40, other: 400, who: OWNER, own: true },
  topics: { model: 'openai/gpt-oss-safeguard-20b', perTopic: 16, who: OWNER },
  final4: { model: 'qwen/qwen3.8-27b', perClause: 10, other: 120, who: OWNER, fresh: true },
  final3: { model: 'qwen/qwen3.8-27b', perClause: 6, other: 60, who: 'a small-business owner with no legal training who has just received the contract' },
};
const OTHER = 'payment terms and invoices, prices and fees owed, confidentiality, indemnification, force majeure, delivery and shipping, acceptance testing, service levels and support, data protection and security, how to send notices, arbitration and courts, termination for breach, tax, staffing, training, marketing obligations, reporting, definitions of terms, territory, product specifications, people and contact details';
// Everyday contract topics that none of the 41 types covers, for training only: what the clause search must leave alone.
const TOPICS = ['when and how invoices are paid, deposits and late payment', 'what the price or fee is and what it includes', 'refunds, returns and credits', 'taxes, duties and who pays them', 'expenses and travel costs', 'keeping information secret, during and after the deal', 'who may see, use, store or sell customer and personal data', 'data security, backups and breaches', 'paying for claims by others (indemnity)', 'events outside anyone’s control: storms, strikes, pandemics', 'delivery dates, shipping, freight and late deliveries', 'who bears the risk of loss or damage in transit and when ownership of goods passes', 'inspecting, testing, accepting and rejecting the work or goods', 'service levels, uptime, support hours and response times', 'repairing defects and fixing mistakes, not how long the warranty lasts', 'how and where to send formal notices', 'arbitration, mediation and talks before a lawsuit', 'which court or city a dispute goes to', 'who pays lawyers and court costs', 'ending the contract because the other side broke it, time to fix a breach', 'bankruptcy or insolvency of a party', 'returning property, materials and data when the contract ends, other than continuing duties', 'staff, key people, and who employs them', 'subcontractors and helpers', 'training and onboarding', 'advertising and promotion duties, marketing budgets', 'using names, logos and brand rules in publicity', 'reports, forecasts and meetings', 'keeping records', 'what a word or a defined term means in the contract', 'the sales territory and where products may be sold', 'product specifications, quality standards and changes to the product', 'ordering, cancelling and changing orders', 'contact persons and responsibilities of each side', 'changing the contract in writing, and which document wins in a conflict', 'following laws, permits, licences from the government and export rules', 'health, safety and working conditions', 'interest, loans, shares and financing terms', 'rent, premises, equipment and maintenance', 'fraud, illegal acts, ethics and conflicts of interest', 'summaries, risks and general questions about the whole contract'];
const UNRELATED = ['general knowledge: famous people, inventors, writers, companies, countries, sport, history', 'everyday life: cooking, travel, pets, health, weather, films, money, hobbies', 'using software, phones and household devices', 'a government regulation, an official standard or a safety rule', 'a company policy, a staff handbook or a training guide', 'an invoice, a financial report, a research paper or a medical leaflet'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ask(model, prompt) {
  for (let tries = 0; tries < 12; tries++) {
    let res;
    try {
      res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(60_000),
        headers: { authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, temperature: 0.9, max_completion_tokens: model.startsWith('qwen/') ? 450 : 5000, // qwen: Groq allows 1,000 output tokens per minute
        reasoning_effort: model.startsWith('openai/') ? 'low' : 'none', messages: [{ role: 'user', content: prompt }] }),
      });
    } catch {
      await sleep(5000); // a lost or silent connection
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers.get('retry-after')) || 20;
      if (wait > 900) throw new Error(`Groq limit for ${model}: try again in ${wait} s`);
      await sleep((wait + 1) * 1000);
      continue;
    }
    if (!res.ok) throw new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 300)}`);
    try {
      return (await res.json()).choices[0].message.content;
    } catch {
      continue; // the connection broke while reading
    }
  }
  throw new Error('Groq: too many retries');
}

/** One question per line; numbering and quotes around a line are removed. */
const lines = (text) => [...new Set(text.split('\n').map((l) => l.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').replace(/^["“](.*)["”]$/, '$1').trim()).filter((l) => l.length > 5))];

async function collect(model, n, prompt) {
  let out = [];
  for (let i = 0; i < 20 && out.length < n; i++) out = [...new Set([...out, ...lines(await ask(model, prompt(Math.min(model.startsWith('qwen/') ? 20 : 50, n - out.length), out))).filter((q) => !seen.has(q.toLowerCase()))])];
  if (out.length < n) throw new Error(`only ${out.length} of ${n} questions`);
  return out.slice(0, n);
}

const name = process.argv[2];
const set = SETS[name];
if (!set) throw new Error(`usage: write-questions.js <${Object.keys(SETS).join('|')}>`);
const out = path.join(DIR, `questions-${name}.json`);
if (fs.existsSync(out)) throw new Error(`${out} exists; it is written once`);
if (!process.env.GROQ_API_KEY) throw new Error('GROQ_API_KEY is not set');
const { clauses } = JSON.parse(fs.readFileSync(path.join(DIR, '../../../src/services/retrieval/clause-model.json'), 'utf8'));

const ownWords = set.own ? '\nDo not use the name of the topic. Describe the situation the way a person would say it, each question with different words and a different example.' : '';
// Wordings of the other files are asked for again, so an unseen question is new.
const seen = new Set(set.fresh ? fs.readdirSync(DIR).filter((f) => /^questions-.*\.json$/.test(f)).flatMap((f) => { const j = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); return [...Object.values(j.types || j.topics || j.questions || {}), j.other || []].flat().map((q) => q.toLowerCase()); }) : []);
const rules = 'Everyday words, no legal jargon unless ordinary people use it. Each question must be understandable on its own. One question per line, no numbering, nothing else.';
if (name === 'unrelated') {
  const questions = {};
  for (const t of UNRELATED) questions[t] = await collect(set.model, 50, (n, had) => `Write ${n} different questions about this subject: ${t}. Everyday words, short and long, many starting with who, when, how long, how much, what happens if, can I. None may be about a contract or an agreement.\n${had.length ? `Already used, do not repeat: ${had.slice(-60).join(' | ')}\n` : ''}One question per line, no numbering, nothing else.`);
  fs.writeFileSync(out, JSON.stringify({ writtenBy: set.model, prompt: 'eval/cuad/everyday/write-questions.js', questions }, null, 1) + '\n');
  process.exit(0);
}

// Saved after every step, so a stop at Groq's limit loses nothing.
const part = path.join(DIR, `questions-${name}.part.json`);
const types = fs.existsSync(part) ? JSON.parse(fs.readFileSync(part, 'utf8')) : {};
if (set.perTopic) {
  for (let i = 0; i < TOPICS.length; i += 3) {
    const t = TOPICS.slice(i, i + 3).join(' / ');
    if (types[t]) continue;
    types[t] = await collect(set.model, 3 * set.perTopic, (n) => `Write ${n} different questions that would be typed into a tool that answers questions about one uploaded contract, by ${set.who}.\nSpread them evenly over these topics:\n${TOPICS.slice(i, i + 3).map((x) => `- ${x}`).join('\n')}\nNone may be about any of these topics: ${clauses.map((c) => c.name).join('; ')}.\nDescribe the situation the way a person would say it, each question with different words.\n${rules}`);
    fs.writeFileSync(part, JSON.stringify(types));
    console.log(t, types[t].length);
  }
  fs.writeFileSync(out, JSON.stringify({ writtenBy: set.model, prompt: 'eval/cuad/everyday/write-questions.js', topics: types }, null, 1) + '\n');
  fs.rmSync(part, { force: true });
  process.exit(0);
}
for (const c of clauses.filter((x) => !types[x.name])) {
  types[c.name] = await collect(set.model, set.perClause, (n) => `Write ${n} different questions that would be typed into a tool that answers questions about one uploaded contract, by ${set.who}.\nEvery question asks about exactly this topic, and not a neighbouring one:\n"${c.name}": ${c.question}${ownWords}\n${rules}`);
  fs.writeFileSync(part, JSON.stringify(types));
  console.log(c.name, types[c.name].length);
}
const other = await collect(set.model, set.other, (n, had) => `Write ${n} different questions that would be typed into a tool that answers questions about one uploaded contract, by ${set.who}.\nTopics to spread over: ${OTHER}.\nNone may be about any of these topics:\n${clauses.map((c) => `- ${c.name}: ${c.question}`).join('\n')}\n${had.length ? `Already used, do not repeat: ${had.slice(-60).join(' | ')}\n` : ''}${rules}`);
fs.writeFileSync(out, JSON.stringify({ writtenBy: set.model, prompt: 'eval/cuad/everyday/write-questions.js', types, other }, null, 1) + '\n');
fs.rmSync(part, { force: true });
console.log(`wrote ${out}`);
