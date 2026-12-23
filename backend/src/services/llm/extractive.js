import { LLMProvider } from './base.js';
import { bm25Tokenize } from '../retrieval/bm25.js';

// Question words that say nothing about the topic, on top of the BM25 stopwords.
const QUESTION_WORDS = new Set(('about am been being had he her his how i me my no not our she so than them they us we ' +
  'why whom whose would you your').split(' '));

const MIN_SHARED_TERMS = 0.34; // share of the question's words the best sentence must contain
const MAX_SENTENCES = 3;
const K1 = 1.2;
const B = 0.75;

/**
 * No-API-key fallback. Produces a grounded answer purely by extracting the
 * best-matching sentences from the retrieved context the caller already put in
 * the prompt — so the end-to-end RAG flow (retrieve → answer → cite → refuse)
 * is demoable and testable without any LLM credentials.
 *
 * The query pipeline passes context as blocks like:
 *   [1] (doc.pdf p.3) some passage text spanning one or more sentences...
 */
export class ExtractiveProvider extends LLMProvider {
  get name() {
    return 'extractive';
  }

  async complete({ prompt, json = false }) {
    if (json) {
      // Risk-extraction path asks for JSON — return an empty-but-valid shape.
      return '{}';
    }

    // Prefer an explicit "Question:" label; otherwise use whatever precedes the
    // context section ("Context:" / "Excerpts:").
    const question = (
      prompt.match(/Question:\s*([\s\S]+?)\s*\n/i)?.[1] ||
      prompt.split(/\n\s*(?:Context|Excerpts?)\s*:/i)[0] ||
      ''
    ).toLowerCase();
    const qTerms = new Set(terms(question));
    if (qTerms.size === 0) {
      return "I couldn't find this in the provided documents.";
    }

    // The query pipeline emits context blocks headed by "[n] (file p.X) ".
    // Blocks are normally one line, but tolerate wrapped lines by appending
    // any non-headed continuation to the current block.
    const blocks = [];
    for (const rawLine of prompt.split('\n')) {
      const head = rawLine.match(/^\s*\[(\d+)\]\s*(?:\([^)]*\)\s*)?(.*)$/);
      if (head) {
        blocks.push({ marker: Number(head[1]), text: head[2].trim() });
      } else if (/^\s*<\/?untrusted_documents>/.test(rawLine)) {
        continue; // data-block delimiters, not passage text
      } else if (blocks.length && rawLine.trim() && !/^\s*(Context|Question|Answer)\b/.test(rawLine)) {
        blocks[blocks.length - 1].text += ' ' + rawLine.trim();
      }
    }

    if (blocks.length === 0) {
      return "I couldn't find this in the provided documents.";
    }

    // Rank the sentences of all passages with BM25: a word that few sentences contain counts more
    // than one that most contain, and a long sentence does not win by length alone.
    const candidates = blocks.flatMap((b) =>
      splitSentences(b.text).map((sentence) => ({ marker: b.marker, sentence, words: terms(sentence) }))
    );
    const avgLen = candidates.reduce((a, c) => a + c.words.length, 0) / candidates.length || 1;
    const df = new Map([...qTerms].map((t) => [t, candidates.filter((c) => c.words.includes(t)).length]));
    let mostShared = 0;
    for (const c of candidates) {
      c.score = 0;
      let shared = 0;
      for (const [t, n] of df) {
        const tf = c.words.filter((w) => w === t).length;
        if (!tf) continue;
        shared++;
        const idf = Math.log(1 + (candidates.length - n + 0.5) / (n + 0.5));
        c.score += (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * c.words.length) / avgLen));
      }
      mostShared = Math.max(mostShared, shared / qTerms.size);
    }

    // Refusal: no retrieved sentence shares enough with the question.
    if (mostShared < MIN_SHARED_TERMS) {
      return "I couldn't find this in the provided documents.";
    }

    const picked = [];
    const seen = new Set();
    for (const c of candidates.filter((x) => x.score > 0).sort((a, b) => b.score - a.score)) {
      const key = c.sentence.slice(0, 60);
      if (seen.has(key)) continue;
      seen.add(key);
      picked.push(c);
      if (picked.length === MAX_SENTENCES) break;
    }

    return picked.map((p) => `${p.sentence} [${p.marker}]`).join(' ');
  }
}

/** Content words without common endings, so "payments" matches "payment" and "notified" "notify". */
function terms(text) {
  return bm25Tokenize(text).filter((w) => !QUESTION_WORDS.has(w)).map(stem);
}

function stem(w) {
  if (w.length < 4 || /\d/.test(w)) return w;
  const s = w.replace(/(?:'s|')$/, '').replace(/ies$|ied$/, 'y').replace(/(ss|us|is)$|(?:s)$/, '$1');
  const cut = s.replace(/(?:ing|ed)$/, '');
  const base = cut !== s && cut.length >= 3 && /[aeiouy]/.test(cut) ? cut.replace(/([^aeiouls])\1$/, '$1') : s;
  return base.length > 3 ? base.replace(/e$/, '') : base;
}

/** Sentences; a lead-in that ends with a colon or a dash keeps the text it introduces. */
function splitSentences(text) {
  const parts = (text || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?;:])\s+(?=[A-Z0-9("'])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 3);
  const out = [];
  for (const p of parts) {
    if (out.length && /[:—]$/.test(out.at(-1))) out[out.length - 1] += ` ${p}`;
    else out.push(p);
  }
  return out;
}
