/* Run me with: node test/run.mjs — or on my own with node.
 *
 * NOBODY SORTABLE LEFT OUT — a question read from a list is kept only if the
 * places it leaves out are places it could not have spoken for (Mithun, 30 Nov
 * 2026: "The answer to the 'kind of species' is numerous and equal to the
 * number of species and therefore not suitable. But a question whether it's a
 * bird, reptile, mammal, frog etc has fewer answers and can be listed.").
 *
 * The sheet the rule was learnt from is pinned here as it really is:
 * test/fixtures/live-species.json — the live sound atlas's own 312 rows,
 * trimmed to the species list and the answer an earlier reading gave. Beside
 * it, a made-up LOKA-shaped atlas of multi-aspect labels, where a question
 * that leaves many places out is RIGHT to (their labels are about what grows
 * there, not about use) and must survive.
 *
 * The small yes/no relevance call is answered by a stand-in here, as every
 * model call in these checks is. No network. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
import * as E from '../api/lib/atlas/enrich.js';
const require = createRequire(import.meta.url);
const RULES = require(ROOT + '/atlas/reading-rules.js');

let pass = 0, fail = 0;
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log('  ' + (ok ? 'PASS' : 'FAIL') + '  ' + label +
    (ok ? '' : '\n        got  ' + JSON.stringify(got) + '\n        want ' + JSON.stringify(want)));
}
const isAbout = (schema) => schema && schema.properties && schema.properties.about;
const lineOf = (o, column) => ((o.columns || []).find((l) => l.column === column) || {}).line || '';

/* ---------------- the live sheet ---------------- */
const LIVE = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/live-species.json'), 'utf8'));
/* The sheet as it reaches a FIRST reading — the answers an earlier reading
   wrote are not on it — and the same sheet as it reaches the NEXT one, every
   place wearing the answer and the species that was cited for it. */
const rows = LIVE.rows.map((r) => ({ name: r.name, latitude: r.latitude, longitude: r.longitude, scientific_names: r.scientific_names }));
const worn = LIVE.rows.map((r) => Object.assign({}, r));
const KINDS = LIVE.kinds.map((k) => k.name);
const ASKED = LIVE.question;
const filled = rows.filter((r) => String(r.scientific_names).trim()).length;
const answeredLive = worn.filter((r) => r.pattern_1 && r.pattern_1 !== 'other').length;
console.log('\n  the live sheet, as it is: ' + rows.length + ' places, ' + filled + ' with a species list, ' + answeredLive + ' answered');
check('the fixture is the live shape the rule was learnt from',
  [rows.length, filled, answeredLive, KINDS.length, rows.filter((r) => String(r.scientific_names).split(';').length === 1 && r.scientific_names).length],
  [312, 307, 138, 5, 148]);

/* The model, as the live reading behaved: a place whose list holds a species
   of one of the five genera is answered with that genus's kind, citing the
   species — read out of the words in front of it, as a model reads. */
const GENUS = KINDS.map((name) => ({ kind: name, word: name.split(' ')[0] }));
const answerIn = (text) => {
  let at = Infinity, got = null;
  for (const g of GENUS) {
    const k = String(text).indexOf(g.word + ' ');
    if (k >= 0 && k < at) { at = k; got = g; }
  }
  if (!got) return null;
  const cited = (String(text).slice(at).match(new RegExp('^' + got.word + ' [A-Za-zÀ-ÿ.-]+')) || [got.word])[0];
  return { kind: got.kind, cited };
};
const liveModel = (about) => async (m, prompt, schema, o) => {
  if (schema && schema.properties && schema.properties.checks) return { checks: [] };
  if (isAbout(schema)) { if (about === 'fail') throw new Error('no model'); return { about }; }
  if (o && o.think) {
    return /scientific_names/.test(prompt)
      ? { verdict: 'questions', reading: 'Recording sites and the species heard at them.', facts: ['what was heard'],
        questions: [{ question: ASKED, kinds: LIVE.kinds.map((k, i) => ({ name: k.name, definition: k.definition, examples: [i + 1, i + 13, i + 25] })) }] }
      : { verdict: 'no_clear_questions', note: '' };
  }
  const qs = [...prompt.matchAll(/^q(\d+) — /gm)].map((x) => Number(x[1]));
  return { rows: prompt.split(/\n(?=\d+\. )/).filter((b) => /^\d+\. /.test(b)).map((b) => {
    const r = { i: Number(b.match(/^(\d+)\./)[1]) };
    const a = answerIn(b);
    for (const n of qs) { if (a) { r['q' + n] = a.kind; r['w' + n] = [a.cited]; } else r['q' + n] = 'other'; }
    return r;
  }) };
};
const fields = RULES.wordColumns(rows);
const read = (opts = {}, about = true) => E.enrichRows(Object.assign({
  rows, fields, title: 'Species sites', mode: 'questions', keepQuestions: [], seedSet: [], nameCol: 'name',
  callBudget: 24, models: { flash: 'stub', flashLite: 'stub' }, callJSON: liveModel(about),
}, opts));
// the next reading of the same layer: the places wear what the last one wrote
const reread = (keep, about = true) => read({ rows: worn, fields: RULES.wordColumns(worn), keepQuestions: keep }, about);

const out = await read();
check('the question is not asked: it leaves places with a common species unanswered, and no key could hold the answers it would take',
  (out.questions || []).map((q) => q.question), []);
check('the column\'s line counts it for the owner in plain words',
  [/its answers left \d+ of the \d+ places that hold a list with no answer/.test(lineOf(out, 'scientific_names')),
    /it would take about \d+ more answers to reach them; a key holds \d+/.test(lineOf(out, 'scientific_names')),
    /shown as tags instead/.test(lineOf(out, 'scientific_names'))], [true, true, true]);
check('the places it left out are handed to the reading\'s second attempt, so it can ask again knowing where the hole is',
  (out.gaps || []).some((g) => g.question === ASKED && g.missing.length > 0), true);

console.log('\n  the settled question on the live sheet');
const settledQ = { col: 'pattern_1', question: ASKED, kinds: LIVE.kinds.map((k) => ({ name: k.name, definition: '' })), columns: ['scientific_names'] };
const again = await reread([settledQ]);
check('it is retired at the next reading, through the gap path — no renumbering',
  [(again.retired || []).map((x) => [x.col, x.columns]), (again.questions || []).map((q) => q.col)], [[['pattern_1', ['scientific_names']]], []]);
check('and the line names the question that went', /“What kind of species is found at this place\?”.*now off the map/.test(lineOf(again, 'scientific_names')), true);
const noWhy = worn.map((r) => Object.assign({}, r, { pattern_1_why: '' }));
const blind = await E.enrichRows({ rows: noWhy, fields: RULES.wordColumns(noWhy), title: 'Species sites', mode: 'questions',
  keepQuestions: [settledQ], seedSet: [], nameCol: 'name', callBudget: 24, models: { flash: 'stub', flashLite: 'stub' }, callJSON: liveModel(true) });
check('…and it works with no cited words stored at all: nothing here reads them', (blind.retired || []).map((x) => x.col), ['pattern_1']);

console.log('\n  nothing is ever dropped on a check that did not happen');
/* The answer to the small call is remembered per process against the
   question, its answers and the things — so a re-reading does not pay for it
   twice. These checks ask the same question with a different answer each
   time, so each one starts with the memory cleared. */
E.forgetAboutChecks();
const kept = await read({}, false);
check('the check is remembered: asking the same thing twice costs one call', E.aboutSignature(ASKED, KINDS, [{ thing: 'x' }]) === E.aboutSignature(ASKED, KINDS.slice().reverse(), ['x']), true);
E.forgetAboutChecks();
check('the small call says the left-out places are about something else: the question stands', (kept.questions || []).map((q) => q.question), [ASKED]);
E.forgetAboutChecks();
const broke = await read({}, 'fail');
check('the small call fails: the question stands', (broke.questions || []).map((q) => q.question), [ASKED]);
E.forgetAboutChecks();
const settledKept = await reread([settledQ], false);
check('a settled question is not retired when the call says "about something else"', (settledKept.retired || []).length, 0);
E.forgetAboutChecks();
const settledBroke = await reread([settledQ], 'fail');
check('nor when the call fails', (settledBroke.retired || []).length, 0);

/* ---------------- a LOKA-shaped atlas of labels about several things ----------------
   Made up. Every place carries labels about what it IS, and the wetland
   places also carry labels about what grows there. "What is this place used
   for?" answers a third of them; the rest are left out — rightly, because
   their labels are about plants, not use. Counting fails; the small call
   says "about something else"; the question stays. */
const USE = { temple: 'Worship', mosque: 'Worship', church: 'Worship', market: 'Trade', shop: 'Trade',
  'bus stop': 'Getting about', ferry: 'Getting about', school: 'Learning' };
const PLANTS = ['pneumatophores', 'red-mangrove', 'tidal-wetland', 'mudflat', 'salt-marsh', 'khazan-field'];
const USES = [...new Set(Object.values(USE))];
const USED_FOR = 'What is this place used for?';
const divar = Array.from({ length: 90 }, (_, i) => {
  const used = i % 3 === 0;
  const labels = used ? [Object.keys(USE)[i % Object.keys(USE).length], PLANTS[i % PLANTS.length]]
    : [PLANTS[i % PLANTS.length], PLANTS[(i + 2) % PLANTS.length]];
  return { loka_name: 'Place ' + (i + 1), labels: labels.join('; '), latitude: 15.5 + i / 1000, longitude: 73.9 + i / 1000 };
});
const divarModel = (about) => async (m, prompt, schema, o) => {
  if (schema && schema.properties && schema.properties.checks) return { checks: [] };
  if (isAbout(schema)) return { about };
  if (o && o.think) {
    return /called "labels"/.test(prompt)
      ? { verdict: 'questions', reading: 'r', facts: ['f'],
        questions: [{ question: USED_FOR, kinds: USES.map((name, k) => ({ name, definition: 'Places used for', examples: [k + 1, k + 4, k + 7] })) }] }
      : { verdict: 'no_clear_questions', note: '' };
  }
  const qs = [...prompt.matchAll(/^q(\d+) — /gm)].map((x) => Number(x[1]));
  return { rows: prompt.split(/\n(?=\d+\. )/).filter((b) => /^\d+\. /.test(b)).map((b) => {
    const r = { i: Number(b.match(/^(\d+)\./)[1]) };
    const it = Object.keys(USE).find((x) => b.indexOf(x) >= 0);
    for (const n of qs) { if (it) { r['q' + n] = USE[it]; r['w' + n] = [it]; } else r['q' + n] = 'other'; }
    return r;
  }) };
};
console.log('\n  a question that leaves places out because it is not about them');
const divarRead = (about, keep = []) => E.enrichRows({ rows: divar, fields: RULES.wordColumns(divar), title: 'Divar', mode: 'questions',
  keepQuestions: keep, seedSet: [], nameCol: 'loka_name', callBudget: 24, models: { flash: 'stub', flashLite: 'stub' }, callJSON: divarModel(about) });
const used = await divarRead(false);
check('"What is this place used for?" is kept, though it answers a third of the places: the rest carry plant labels, not uses',
  (used.questions || []).map((q) => q.question), [USED_FOR]);
const usedSettled = await divarRead(false, [{ col: 'pattern_1', question: USED_FOR, kinds: USES.map((name) => ({ name, definition: '' })), columns: ['labels'] }]);
check('…and a settled one of the same shape is not retired', [(usedSettled.retired || []).length, (usedSettled.questions || []).map((q) => q.col)], [0, ['pattern_1']]);

/* ---------------- a real grouping question over a list ----------------
   Ordinary LOKA data: half the places carry a label of a second theme. Every
   place has an answer, so counting never even reaches the small call. */
const THEME = {
  temple: 'Culture', mural: 'Culture', 'festival ground': 'Culture', library: 'Culture',
  lake: 'Nature', grove: 'Nature', wetland: 'Nature', 'big tree': 'Nature',
  'bus stop': 'Everyday', market: 'Everyday', 'school gate': 'Everyday', 'water tap': 'Everyday',
};
const ITEMS = Object.keys(THEME);
const THEMES = ['Culture', 'Nature', 'Everyday'];
const PLACE_Q = 'What kind of place is this?';
const themeModel = async (m, prompt, schema, o) => {
  if (schema && schema.properties && schema.properties.checks) return { checks: [] };
  if (isAbout(schema)) return { about: true };          // even "yes" must not drop these: counting does not fail
  if (o && o.think) {
    return /called "labels"/.test(prompt)
      ? { verdict: 'questions', reading: 'r', facts: ['f'],
        questions: [{ question: PLACE_Q, kinds: THEMES.map((name, k) => ({ name, definition: 'Places that', examples: [k + 1, k + 4, k + 7] })) }] }
      : { verdict: 'no_clear_questions', note: '' };
  }
  const qs = [...prompt.matchAll(/^q(\d+) — /gm)].map((x) => Number(x[1]));
  return { rows: prompt.split(/\n(?=\d+\. )/).filter((b) => /^\d+\. /.test(b)).map((b) => {
    const r = { i: Number(b.match(/^(\d+)\./)[1]) };
    const it = ITEMS.find((x) => b.indexOf(x) >= 0);
    for (const n of qs) { if (it) { r['q' + n] = THEME[it]; r['w' + n] = [it]; } else r['q' + n] = 'other'; }
    return r;
  }) };
};
async function themed(label, rowsIn) {
  const base = { rows: rowsIn, fields: RULES.wordColumns(rowsIn), title: 'Corners', mode: 'questions', seedSet: [],
    nameCol: 'loka_name', callBudget: 24, models: { flash: 'stub', flashLite: 'stub' }, callJSON: themeModel };
  const fresh = await E.enrichRows(Object.assign({}, base, { keepQuestions: [] }));
  const worn = rowsIn.map((r) => {
    const it = ITEMS.find((x) => String(r.labels).indexOf(x) >= 0);
    return it ? Object.assign({}, r, { pattern_1: THEME[it], pattern_1_why: it }) : Object.assign({}, r);
  });
  const settledIn = { col: 'pattern_1', question: PLACE_Q, kinds: THEMES.map((name) => ({ name, definition: '' })), columns: ['labels'] };
  const settled = await E.enrichRows(Object.assign({}, base, { rows: worn, fields: RULES.wordColumns(worn), keepQuestions: [settledIn] }));
  check(label + ': asked as a new question, and not retired as a settled one',
    [(fresh.questions || []).map((q) => q.question), (settled.retired || []).length, (settled.questions || []).map((q) => q.col)],
    [[PLACE_Q], 0, ['pattern_1']]);
}
console.log('\n  a real grouping question over a list is kept, and never retired');
const themedRows = (everyNth) => Array.from({ length: 60 }, (_, i) => {
  const a = ITEMS[i % ITEMS.length], b = ITEMS[(i + 5) % ITEMS.length];
  const labels = (i % everyNth ? [a, b] : [a]).filter((x, k, l) => l.indexOf(x) === k);
  return { loka_name: 'Place ' + (i + 1), labels: labels.join('; '), latitude: 12.9 + i / 1000, longitude: 77.5 + i / 1000 };
});
await themed('half the places carry a label of a second theme', themedRows(2));
await themed('two thirds of them do', themedRows(3));
// a long tail of one-off tags: those places are excused, so nothing is left out
await themed('a long tail of one-off tags nobody grouped', Array.from({ length: 60 }, (_, i) => ({
  loka_name: 'Place ' + (i + 1),
  labels: i % 20 < 9 ? ITEMS[i % ITEMS.length] : 'one-off-' + i,
  latitude: 12.9 + i / 1000, longitude: 77.5 + i / 1000,
})));

console.log('\n  a question that also reads prose is none of this rule\'s business');
const noted = worn.map((r, i) => Object.assign({}, r, {
  notes: 'We walked the stream at dawn and wrote down what we could hear from the bank, number ' + (i + 1) + '.',
}));
const bothQ = { col: 'pattern_1', question: ASKED, kinds: LIVE.kinds.map((k) => ({ name: k.name, definition: '' })), columns: ['scientific_names', 'notes'] };
const withProse = await E.enrichRows({ rows: noted, fields: RULES.wordColumns(noted), title: 'Species sites', mode: 'questions',
  keepQuestions: [bothQ], seedSet: [], nameCol: 'name', callBudget: 24, models: { flash: 'stub', flashLite: 'stub' }, callJSON: liveModel(true) });
check('a settled question read from a list AND a description is not retired — reading prose is real reading',
  [(withProse.retired || []).length, (withProse.questions || []).map((q) => q.col)], [0, ['pattern_1']]);

console.log('\n  a column with far more values than answers, one value a place');
/* 60 crop varieties, one a place: a one-item cell is a list of one, so the
   same counting applies — but the reading's own floor (a kind must fit three
   places) gets there first, and the outcome is unchanged. */
const VARIETIES = Array.from({ length: 60 }, (_, k) => 'Variety ' + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[k % 26] + (k + 1));
const crops = rows.map((r, i) => ({ name: r.name, latitude: r.latitude, longitude: r.longitude, variety: VARIETIES[i % VARIETIES.length] }));
const cropModel = async (m, prompt, schema, o) => {
  if (schema && schema.properties && schema.properties.checks) return { checks: [] };
  if (isAbout(schema)) return { about: true };
  if (o && o.think) {
    return /variety/.test(prompt)
      ? { verdict: 'questions', reading: 'Fields and what grows in them.', facts: ['what grows'],
        questions: [{ question: 'Which variety grows here?', kinds: VARIETIES.slice(0, 5).map((name, k) => ({ name, definition: 'Fields of', examples: [k + 1, k + 61, k + 121] })) }] }
      : { verdict: 'no_clear_questions', note: '' };
  }
  const qs = [...prompt.matchAll(/^q(\d+) — /gm)].map((x) => Number(x[1]));
  return { rows: prompt.split(/\n(?=\d+\. )/).filter((b) => /^\d+\. /.test(b)).map((b) => {
    const r = { i: Number(b.match(/^(\d+)\./)[1]) };
    const v = VARIETIES.find((x) => b.indexOf(x) >= 0);
    for (const n of qs) { if (v && VARIETIES.slice(0, 5).indexOf(v) >= 0) { r['q' + n] = v; r['w' + n] = [v]; } else r['q' + n] = 'other'; }
    return r;
  }) };
};
const cropOut = await E.enrichRows({ rows: crops, fields: RULES.wordColumns(crops), title: 'Fields', mode: 'questions',
  keepQuestions: [], seedSet: [], nameCol: 'name', callBudget: 24, models: { flash: 'stub', flashLite: 'stub' }, callJSON: cropModel });
check('five of sixty varieties, each a handful of places, is not a question', (cropOut.questions || []).map((q) => q.question), []);
check('and the owner is told, on the column\'s own line', lineOf(cropOut, 'variety').length > 0, true);

console.log('\n  ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
