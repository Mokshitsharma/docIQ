/**
 * Checks each statement of an answer against the passages it cites.
 *
 * Lexical, no second LLM call: a cited statement counts as supported when every figure in it
 * appears in the cited passages and at least MIN_TERM_OVERLAP of its content words do. It
 * catches wrong figures and citations to unrelated passages. It cannot detect a reversed
 * meaning ("may" for "may not"), and a loose paraphrase can be reported as unsupported.
 * On the 5 eval documents, 12% of sentences (134/1,120) also pass against another passage of the
 * same document, and 0.3% (3/1,135) against a passage of another document. The overlap value is a
 * judgement: no human-labelled LLM answers were available to tune it.
 */
export const MIN_TERM_OVERLAP = 0.6;
const MIN_TERMS = 3; // shorter fragments ("per month", "In summary:") are not judged on their own

const MARKER = /\[\d+(?:\s*,\s*\d+)*\]/g;
const MARKER_GROUP = /((?:\s*\[\d+(?:\s*,\s*\d+)*\])+)/;

const STOPWORDS = new Set(
  ('a an and are as at be been by for from has have had if in into is it its of on or that the their then there these ' +
    'this those to was were will with which who whom whose when where how what may must shall should would could can do ' +
    'does did not no any all such than under within per also').split(' ')
);
const UNITS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const NUMBER_WORD = new RegExp(`\\b(?:(${Object.keys(TENS).join('|')})(?:[- ](${UNITS.slice(1, 10).join('|')}))?|(${UNITS.slice(2).join('|')}))\\b`, 'g');

const stem = (w) => w.replace(/(?:ing|ed|es|s|e)$/, '') || w;

function analyse(text) {
  const t = String(text)
    .toLowerCase()
    .replace(/(\d),(?=\d{3})/g, '$1')
    .replace(NUMBER_WORD, (_m, ten, unit, small) => ` ${ten ? TENS[ten] + (unit ? UNITS.indexOf(unit) : 0) : UNITS.indexOf(small)} `);
  return {
    figures: new Set((t.match(/\d+(?:\.\d+)*/g) || []).map((n) => n.replace(/^0+(?=\d)/, ''))),
    terms: new Set((t.match(/[a-z]{2,}/g) || []).filter((w) => !STOPWORDS.has(w)).map(stem)),
  };
}

/** Is `statement` lexically supported by `passages` (texts) taken together? */
export function isSupported(statement, passages) {
  const s = analyse(statement);
  const p = analyse(passages.join('\n'));
  for (const f of s.figures) if (!p.figures.has(f)) return false;
  if (!s.terms.size) return s.figures.size > 0;
  let found = 0;
  for (const w of s.terms) if (p.terms.has(w)) found++;
  return found / s.terms.size >= MIN_TERM_OVERLAP;
}

const markersIn = (s, max) =>
  [...new Set((s.match(/\d+/g) || []).map(Number))].filter((n) => n >= 1 && n <= max);

/** Split an answer into `{ text, markers }` statements; a marker belongs to the sentence it closes. */
export function splitStatements(answer, passageCount) {
  const out = [];
  const parts = String(answer).split(MARKER_GROUP); // text, markers, text, markers, …, text
  let open = null; // cited statement whose sentence has not ended yet ("$5 [1] per month.")
  for (let i = 0; i < parts.length; i += 2) {
    let text = parts[i];
    const markers = i + 1 < parts.length ? markersIn(parts[i + 1], passageCount) : null;
    if (/^\s*[.!?;:]/.test(text)) {
      open = null;
      text = text.replace(/^[\s.!?;:]+/, '');
    }
    const pieces = text.split(/(?<=[.!?])\s+(?=[A-Z0-9("'•*-])|\n+/).map((s) => s.trim()).filter(Boolean);
    pieces.forEach((piece, j) => {
      const own = j === pieces.length - 1 ? markers : null;
      if (j === 0 && open && !own) open.text += ` ${piece}`;
      else out.push({ text: piece, markers: own || [] });
    });
    const last = out[out.length - 1];
    open = last && markers?.length && !/[.!?;:]\s*$/.test(text) ? last : null;
  }
  // "The U.S. Government …": glue fragments too short to be a sentence onto the next statement.
  const merged = [];
  let carry = '';
  for (const s of out) {
    const full = carry + s.text;
    const { terms, figures } = analyse(full);
    if (!s.markers.length && terms.size + figures.size < MIN_TERMS) {
      carry = `${full} `;
      continue;
    }
    carry = '';
    merged.push({ text: full, markers: s.markers });
  }
  return merged;
}

/**
 * passages: the texts shown to the model, in marker order.
 * status: supported   every statement is cited and supported
 *         partial     some statements are, some are uncited or unsupported
 *         unsupported the answer has citations, but no statement is supported by them
 *         uncited     the answer cites nothing
 */
export function checkCitations(answer, passages) {
  const statements = splitStatements(answer, passages.length).map((s) => ({
    ...s,
    supported: s.markers.length ? isSupported(s.text, s.markers.map((n) => passages[n - 1])) : null, // null = no citation to check
  }));
  const cited = [...new Set((String(answer).match(MARKER) || []).flatMap((m) => markersIn(m, passages.length)))];
  const ok = statements.filter((s) => s.supported).length;
  let status = 'partial';
  if (!cited.length) status = 'uncited';
  else if (!ok) status = 'unsupported';
  else if (ok === statements.length) status = 'supported';
  return { status, cited, statements };
}

/** "[1, 2]" → "[1][2]", so every marker can be linked on its own. */
export const normalizeMarkers = (answer) =>
  answer.replace(MARKER, (m) => m.match(/\d+/g).map((n) => `[${n}]`).join(''));
