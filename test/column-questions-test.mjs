/* Run me with: node test/run.mjs — or on my own with node.
 * Paths are worked out from where this file sits, never from where you
 * happen to be standing when you run it. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/* A READY-MADE COLUMN IS ASKED AS A QUESTION (Mithun, 1 Dec 2026: "Why can't
   'Main animal group' be a question?"). The live sound atlas's best sorting —
   one tidy column, five values — sat under "More on this map" while the
   questions list held one thin question. Such a column is now a question of
   its own: its values are the answers, word for word, nothing sent to a model
   to be regrouped, and only the WORDING asked for. No network, no model. */
import * as E from '../api/lib/atlas/enrich.js';
import { soundSites, soundModel, ASKED, STATES } from './fixtures/sound-sites.mjs';
const require = createRequire(import.meta.url);
const RULES = require(ROOT + '/atlas/reading-rules.js');
const LABELS = require(ROOT + '/atlas/label-rules.js');

let pass = 0, fail = 0;
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log('  ' + (ok ? 'PASS' : 'FAIL') + '  ' + label +
    (ok ? '' : '\n        got  ' + JSON.stringify(got) + '\n        want ' + JSON.stringify(want)));
}

const rows = soundSites();
const fields = RULES.wordColumns(rows);
const KNOWN = new Set(STATES.map((s) => s.toLowerCase()));
const read = (opts = {}) => E.enrichRows(Object.assign({
  rows, fields, title: 'Sound sites', mode: 'questions', keepQuestions: [], seedSet: [], nameCol: 'name',
  callBudget: 24, placeNames: KNOWN, models: { flash: 'stub', flashLite: 'stub' }, callJSON: soundModel({}),
}, opts));
const lineOf = (o, column) => ((o.columns || []).find((l) => l.column === column) || {}).line || '';
const out = await read();
const mainQ = (out.questions || []).find((q) => (q.columns || []).join() === 'main_animal_group') || { counts: [] };

console.log('\n  1. the sound sheet: the plain column becomes a question, in the questions list');
check('it is asked, with the wording the model wrote for it', [mainQ.question, mainQ.fromColumn], [ASKED.main, true]);
check('its answers are the column\'s own values, verbatim, commonest first',
  mainQ.counts.map((c) => [c.name, c.count]), [['Birds', 60], ['Mammals', 24], ['Frogs', 24], ['Insects', 12]]);
check('every place that has a value is answered, and a blank cell is no answer',
  [mainQ.answered, mainQ.categories.filter(Boolean).length], [120, 120]);
check('each answer\'s words are the cell as it stands', mainQ.why[0], [rows[0].main_animal_group]);
check('the question that was read from the places\' words is kept beside it',
  (out.questions || []).map((q) => q.question).sort(), [ASKED.main, ASKED.habitat].sort());
check('the species list is still not asked', (out.questions || []).some((q) => (q.columns || []).includes('animals_heard')), false);
check('the owner\'s line says it is asked as written, not "the map can already colour places by this"',
  lineOf(out, 'main_animal_group'),
  'Main animal group: asked as it is written, with its own 4 answers: “' + ASKED.main + '” (reaches 120 of 120 places)');
{
  const log = {};
  await read({ callJSON: soundModel(log) });
  const sent = (log.wording || []).join('\n');
  check('one call words every such column together, and nothing about a place is sent',
    [(log.wording || []).length, /- column "main_animal_group" — its answers: "Birds", "Mammals"/.test(sent), /Site 1\b/.test(sent)],
    [1, true, false]);
}

console.log('\n  2. a survey sheet: only the columns that fit, and never more than three');
/* One location column, one people column, one column of fourteen answers, two
   few-answer columns, one of them half empty, one number, one list. */
const KINDS = ['Tap', 'Well', 'Borewell'], CARE = ['Working', 'Needs repair', 'Broken'];
const WARDS = ['Ward 1', 'Ward 2', 'Ward 3', 'Ward 4'];
const HANDS = ['a@example.test', 'b@example.test', 'c@example.test'];
const TOOLS = Array.from({ length: 14 }, (_, k) => 'Tool ' + (k + 1));
const survey = Array.from({ length: 60 }, (_, i) => ({
  name: 'Point ' + (i + 1),
  district: ['Mapusa', 'Bicholim', 'Ponda', 'Pernem'][i % 4],
  recorded_by: HANDS[i % 3],
  source_kind: KINDS[i % 3],
  condition: i % 5 ? CARE[i % 3] : '',
  tool: TOOLS[i % 14],
  users: String(10 + (i % 40)),
  plants: ['Neem', 'Peepal', 'Mango'].slice(0, 1 + (i % 3)).join('; '),
  latitude: 15 + (i % 10) / 10, longitude: 73 + (i % 10) / 10,
}));
const tc = E.textColumns(survey, RULES.wordColumns(survey), { nameCol: 'name', places: null });
const asksItself = tc.passed.filter((p) => p.asksItself).map((p) => p.column);
check('the two tidy columns are asked as they are written', asksItself.sort(), ['condition', 'source_kind']);
check('a people column, a fourteen-answer column, a number and a list are not',
  ['recorded_by', 'tool', 'users', 'plants'].map((c) => asksItself.includes(c)), [false, false, false, false]);
check('a column half empty is still asked — the key-shape test is the floor (its values name six in ten places)',
  (tc.passed.find((p) => p.column === 'condition') || {}).filled, 48);
check('and the question it gives holds its own values',
  E.columnKeyAnswers(survey, 'source_kind').kinds.map((k) => k.name), KINDS);
{
  // eight tidy columns, and only the three best-filled are asked
  const many = Array.from({ length: 60 }, (_, i) => {
    const r = { name: 'P' + i, latitude: 15, longitude: 73 };
    for (let c = 0; c < 8; c++) r['col_' + c] = (i % (c + 7) ? ['One', 'Two', 'Three'][i % 3] : '');
    return r;
  });
  const got = E.textColumns(many, RULES.wordColumns(many), { nameCol: 'name' });
  // the three best-filled (55 of 60 each here, so the sheet's own order breaks the tie)
  check('at most three such questions on a layer, the best-filled first',
    got.passed.filter((p) => p.asksItself).map((p) => p.column), ['col_5', 'col_6', 'col_7']);
  check('the rest keep the line they have today',
    (got.passed.find((p) => p.column === 'col_0') || {}).why, 'the map can already colour places by this (3 answers)');
}

console.log('\n  3. no model to word it: the question is still asked');
{
  const quiet = await read({ callJSON: async (model, prompt, schema, o) => {
    if (schema && schema.properties && schema.properties.questions &&
        schema.properties.questions.items.properties.column) throw new Error('no model');
    return soundModel({})(model, prompt, schema, o);
  } });
  const q = (quiet.questions || []).find((x) => (x.columns || []).join() === 'main_animal_group') || {};
  check('the wording falls back to the column\'s own name', q.question, 'What is the main animal group?');
  check('and its answers are exactly the same', (q.counts || []).map((c) => c.name), ['Birds', 'Mammals', 'Frogs', 'Insects']);
}

console.log('\n  3b. the live sheet\'s own shape: 312 sites, five answers, one of them on a single place');
{
  /* The shape of the live sound atlas (nobody's data: made-up sites). The
     blank cell is the 312th. */
  const GROUPS = [['Birds', 202], ['Frogs', 97], ['Mammals', 7], ['Insects', 4], ['Fish', 1], ['', 1]];
  const live = [];
  GROUPS.forEach(([g, n]) => { for (let k = 0; k < n; k++) live.push(g); });
  const liveRows = live.map((g, i) => ({
    name: 'Site ' + (i + 1),
    state: STATES[i % STATES.length],
    main_animal_group: g,
    habitat: i >= 177 ? ['Forest', 'Marsh', 'Scrub'][i % 3] : '',
    scientific_names: ['Ninox scutulata', 'Psilopogon viridis', 'Rhacophorus malabaricus'].slice(0, 1 + (i % 3)).join('; '),
    species_count: String(1 + (i % 20)),
    latitude: 25 + (i % 10) / 10, longitude: 85 + (i % 10) / 10,
  }));
  // a reading that can word the column but finds nothing else
  const quiet = async (model, prompt, schema, o) => {
    if (schema && schema.properties && schema.properties.checks) return { checks: [] };
    if (schema && schema.properties && schema.properties.questions && schema.properties.questions.items.properties.column) {
      return { questions: [{ column: 'main_animal_group', question: 'What kind of animal is heard here?', noun: '' }] };
    }
    if (o && o.think) return { verdict: 'no_clear_questions', note: '' };
    return { rows: [] };
  };
  const liveOut = await E.enrichRows({ rows: liveRows, fields: RULES.wordColumns(liveRows), title: 'Sound', mode: 'questions',
    keepQuestions: [], seedSet: [], nameCol: 'name', callBudget: 24, placeNames: KNOWN,
    models: { flash: 'stub', flashLite: 'stub' }, callJSON: quiet });
  const q = (liveOut.questions || [])[0] || { counts: [] };
  check('the column is the question the map gets', [(liveOut.questions || []).length, q.question],
    [1, 'What kind of animal is heard here?']);
  check('its five answers, verbatim and commonest first, the one-place and four-place ones kept',
    q.counts.map((c) => [c.name, c.count]), [['Birds', 202], ['Frogs', 97], ['Mammals', 7], ['Insects', 4], ['Fish', 1]]);
  check('311 of 312 places answered — the blank cell is no answer', [q.answered, q.categories.filter(Boolean).length], [311, 311]);
}

console.log('\n  4. the next reading keeps it, with the same number and the same words');
const shaped = RULES.shapeReading(rows, out.questions || []);
const mainCol = Object.keys(shaped.keyLabels).find((c) => shaped.keyLabels[c] === ASKED.main);
const settled = RULES.settledQuestions({ keyLabels: shaped.keyLabels, keyKinds: shaped.keyKinds, keyColumns: shaped.keyColumns }, shaped.rows);
const again = await read({ rows: shaped.rows, keepQuestions: settled });
const mainAgain = (again.questions || []).find((q) => q.question === ASKED.main) || {};
check('the question comes back, same column, same answers, nothing retired',
  [mainAgain.col, (mainAgain.counts || []).map((c) => c.name), (again.retired || []).length],
  [mainCol, ['Birds', 'Mammals', 'Frogs', 'Insects'], 0]);
check('and it is still answered from the column, not by a model', mainAgain.fromColumn, true);
check('the places wear their own values', [shaped.rows[0][mainCol], shaped.rows[0][mainCol + '_why']],
  [rows[0].main_animal_group, rows[0].main_animal_group]);

console.log('\n  5. the map offers it once: in the questions list, not again as a key');
/* Through the viewer's own key machinery (the lift test/keys-fold-test.mjs
   uses), so this is what a reader really sees under "Mark each place by". */
const js = fs.readFileSync(ROOT + '/atlas/atlas.js', 'utf8');
const fn = (name) => {
  const i = js.indexOf('\n  function ' + name + '(');
  if (i < 0) throw new Error('no function ' + name);
  const j = js.indexOf('\n  }\n', i);
  const k = js.indexOf('\n', i + 1);
  return /\}\s*$/.test(js.slice(i, k)) && js.slice(i, k).split('{').length === js.slice(i, k).split('}').length
    ? js.slice(i, k) + '\n' : js.slice(i, j + 4) + '\n';
};
const constant = (name) => {
  const m = js.match(new RegExp('\\n  var ' + name + ' = [^;]*;'));
  if (!m) throw new Error('no var ' + name);
  return m[0] + '\n';
};
const lib = new Function('LokaLabelRules',
  ['KEY_MAX', 'KEY_CAP', 'KEY_DOMINANCE', 'QUESTION_MIN_REACH', 'KEY_LOPSIDED_MIN_KINDS', 'KEY_MIN_SHARED', 'DATEY', 'MONTHS'].map(constant).join('') +
  ['prettyCol', 'colLabel', 'dateKeyName', 'looksLikeDates', 'dateBucket', 'dateGrain', 'unbrace', 'unquotePiece',
    'cellText', 'skipSearchValue', 'sharedShare', 'computeKeyOptions'].map(fn).join('') +
  'return { computeKeyOptions: computeKeyOptions };')(LABELS);
const pins = (list) => list.map((p) => ({ type: 'Feature', properties: p, geometry: null }));
const offered = (L, list) => lib.computeKeyOptions(L, pins(list)).filter((o) => !o.tooFew && !o.scattered).map((o) => o.col);
{
  const L = { id: 't', type: 'marker', userLayer: true,
              keyLabels: shaped.keyLabels, keyKinds: shaped.keyKinds, keyColumns: shaped.keyColumns };
  const feats = shaped.rows.map((r) => ({ properties: r }));
  check('the column is not offered as a key of its own', LABELS.askedAsAQuestion(L, 'main_animal_group', feats), ASKED.main);
  check('…and the panel agrees: the question is there, the column is not',
    [offered(L, shaped.rows).includes(mainCol), offered(L, shaped.rows).includes('main_animal_group')], [true, false]);
  // its list puts each place's main group first, so it sorts the map the same way (Mithun, 4 Dec 2026)
  check('the list column whose first group is the main group is that question again', LABELS.askedAsAQuestion(L, 'animal_groups', feats), ASKED.main);
  check('a column that sorts another way still is a key', LABELS.askedAsAQuestion(L, 'gear', feats), '');
  check('and a question the owner hid gives the column back',
    offered(Object.assign({ hiddenKeys: [mainCol] }, L), shaped.rows).includes('main_animal_group'), true);
}
/* Two keys the reader must not lose. Both were hidden by an earlier, looser
   rule (agreement at eight in ten, no floor on reach). */
{
  const L = { id: 't', type: 'marker', userLayer: true, keyLabels: { pattern_1: 'What is this place for?' },
              keyColumns: { pattern_1: ['habitat'] } };
  const few = Array.from({ length: 300 }, (_, i) => ({ name: 'P' + i,
    habitat: i < 2 ? 'Wetland' : (i < 200 ? 'Dry forest' : ''),
    pattern_1: i < 2 ? 'Wetland' : (i < 200 ? '' : 'Riverine') }));
  check('a question that agrees with a column on two places of three hundred hides nothing',
    [LABELS.askedAsAQuestion(L, 'habitat', pins(few)), offered(L, few)], ['', ['pattern_1', 'habitat']]);
  const thin = Array.from({ length: 300 }, (_, i) => ({ name: 'P' + i,
    habitat: ['Wetland', 'Dry forest', 'Scrub'][i % 3],
    pattern_1: i < 45 ? ['Wetland', 'Dry forest', 'Scrub'][i % 3] : '' }));
  check('nor does one the panel will not even offer — answered on 45 of 300 places',
    [LABELS.askedAsAQuestion(L, 'habitat', pins(thin)), offered(L, thin)], ['', ['habitat']]);
}

console.log('\n  5b. a question READ from the places\' own words beats the column it agrees with');
/* Reading a description and arriving at what a plain column says is real
   reading, in the reader's words (the decision of 28 Nov 2026, kept). The
   column is offered as a key under "More on this map" as before. */
{
  const shapes = [
    { what: 'an event sheet: descriptions beside a "type" column', column: 'type',
      words: { Walk: 'A walk along the river', Talk: 'A talk in the hall', Show: 'A show on the green' },
      text: 'description', question: 'What do people do here?',
      kinds: { Walk: 'Walking', Talk: 'Talking', Show: 'Watching' } },
    { what: 'a survey sheet: notes beside a "condition" column', column: 'condition',
      words: { Working: 'The pump runs well every day', 'Needs repair': 'The handle is loose and stiff', Broken: 'Nothing comes out at all' },
      text: 'notes', question: 'How well does it work?',
      kinds: { Working: 'In use', 'Needs repair': 'Half working', Broken: 'Out of use' } },
  ];
  for (const s of shapes) {
    const vals = Object.keys(s.words);
    const sheet = Array.from({ length: 60 }, (_, i) => ({ name: 'P' + i, [s.column]: vals[i % 3],
      [s.text]: s.words[vals[i % 3]] + ' at number ' + i, latitude: 15, longitude: 73 }));
    const model = async (mod, prompt, schema, o) => {
      if (schema && schema.properties && schema.properties.checks) return { checks: [] };
      if (schema && schema.properties && schema.properties.questions && schema.properties.questions.items.properties.column) {
        return { questions: [] };
      }
      if (o && o.think) {
        return (prompt.match(/ONE column of its data, called "([^"]+)"/) || [])[1] === s.text
          ? { verdict: 'questions', reading: '', facts: [],
              questions: [{ question: s.question, about: 1, kinds: vals.map((v, k) => ({ name: s.kinds[v], definition: '', examples: [k, k + 3, k + 6] })) }] }
          : { verdict: 'no_clear_questions', note: '' };
      }
      return { rows: prompt.split(/\n(?=\d+\. )/).filter((b) => /^\d+\. /.test(b)).map((b) => {
        const i = Number(b.match(/^(\d+)\./)[1]);
        const v = vals.find((x) => b.includes(s.words[x].split(' ')[1]));
        return v ? { i, q0: s.kinds[v], w0: [s.words[v].split(' ')[1]] } : { i };
      }) };
    };
    const got = await E.enrichRows({ rows: sheet, fields: RULES.wordColumns(sheet), title: '', mode: 'questions',
      keepQuestions: [], seedSet: [], nameCol: 'name', callBudget: 24,
      models: { flash: 'stub', flashLite: 'stub' }, callJSON: model });
    check(s.what + ': the reading keeps its own question, not the column\'s',
      (got.questions || []).map((x) => [x.question, (x.columns || []).join()]), [[s.question, s.text]]);
    check('…and the column is still a key under "More on this map"',
      LABELS.askedAsAQuestion({ keyLabels: { pattern_1: s.question }, keyColumns: { pattern_1: [s.text] } }, s.column,
        RULES.shapeReading(sheet, got.questions).rows), '');
  }
  // three tidy columns, and the prose question agrees with the MIDDLE one
  const KINDS = { shade: ['Red', 'Green', 'Blue'], doing: ['Stroll', 'Lecture', 'Concert'], band: ['One', 'Two', 'Three'] };
  const SAID = { Stroll: 'walking', Lecture: 'listening', Concert: 'watching' };
  const WORDED = { shade: 'What colour is it?', doing: 'Which sort of gathering is it?', band: 'Which band is it in?' };
  const three = Array.from({ length: 60 }, (_, i) => ({ name: 'P' + i,
    shade: KINDS.shade[i % 3], doing: KINDS.doing[Math.floor(i / 4) % 3], band: KINDS.band[Math.floor(i / 5) % 3],
    description: 'At number ' + i + ' a morning of ' + SAID[KINDS.doing[Math.floor(i / 4) % 3]] + ' by the water',
    latitude: 15, longitude: 73 }));
  const model = async (mod, prompt, schema, o) => {
    if (schema && schema.properties && schema.properties.checks) return { checks: [] };
    if (schema && schema.properties && schema.properties.questions && schema.properties.questions.items.properties.column) {
      return { questions: [...prompt.matchAll(/- column "([^"]+)"/g)].map((m) => ({ column: m[1], question: WORDED[m[1]] || '', noun: '' })) };
    }
    if (o && o.think) {
      return (prompt.match(/ONE column of its data, called "([^"]+)"/) || [])[1] === 'description'
        ? { verdict: 'questions', reading: '', facts: [],
            questions: [{ question: 'What do people do here?', about: 1,
              kinds: ['Ramblers', 'Listeners', 'Watchers'].map((name, k) => ({ name, definition: '', examples: [k * 4, k * 4 + 1, k * 4 + 2] })) }] }
        : { verdict: 'no_clear_questions', note: '' };
    }
    return { rows: prompt.split(/\n(?=\d+\. )/).filter((b) => /^\d+\. /.test(b)).map((b) => {
      const i = Number(b.match(/^(\d+)\./)[1]);
      const v = Object.keys(SAID).find((x) => b.includes(SAID[x]));
      return v ? { i, q0: { Stroll: 'Ramblers', Lecture: 'Listeners', Concert: 'Watchers' }[v], w0: [SAID[v]] } : { i };
    }) };
  };
  const got = await E.enrichRows({ rows: three, fields: RULES.wordColumns(three), title: '', mode: 'questions',
    keepQuestions: [], seedSet: [], nameCol: 'name', callBudget: 24,
    models: { flash: 'stub', flashLite: 'stub' }, callJSON: model });
  check('the middle of three columns drops out, and the other two stand unharmed',
    (got.questions || []).map((x) => (x.columns || []).join()), ['shade', 'band', 'description']);
  check('each still carries its own answers — the two columns their values, the reading its own words',
    [(got.questions || []).slice(0, 2).map((x) => x.counts.map((c) => c.name).sort()),
     (got.questions || [])[2].counts.every((c) => ['Ramblers', 'Listeners', 'Watchers'].includes(c.name))],
    [[['Blue', 'Green', 'Red'], ['One', 'Three', 'Two']], true]);
}

console.log('\n  6. retired when the column stops being one a key can hold');
{
  /* The layer gained places, and they brought twenty new values with them:
     the ones read before still wear their own cell. */
  const grown = shaped.rows.concat(shaped.rows.slice(0, 60).map((r, i) => Object.assign({}, r,
    { name: 'New ' + i, main_animal_group: 'Group ' + (i % 20), pattern_1: '', pattern_1_why: '' })));
  const after = await read({ rows: grown, keepQuestions: settled });
  check('a column grown past ten answers takes its question off the map, and says what became of it',
    (after.retired || []).map((x) => [x.col, x.why]),
    [[mainCol, 'its answers are the Main animal group column’s own values, and that column now holds 24 of them —' +
      ' more than one key can hold; it stays on each place’s card']]);
  // eight values is a key, twelve is not
  const atEight = shaped.rows.concat(shaped.rows.slice(0, 20).map((r, i) => Object.assign({}, r,
    { name: 'New ' + i, main_animal_group: 'Group ' + (i % 4), pattern_1: '', pattern_1_why: '' })));
  check('a column that grew to eight answers keeps its question',
    (await read({ rows: atEight, keepQuestions: settled })).retired || [], []);
  /* A question somebody's reading chose — seven of the column's twelve
     values, in the model's own words for two of them — is not this rule's
     to retire, however many values the column holds. */
  const twelve = shaped.rows.map((r, i) => Object.assign({}, r,
    { main_animal_group: 'Group ' + (i % 12), pattern_1: i % 12 < 7 ? 'Group ' + (i % 12) : (i % 12 < 9 ? 'Elsewhere' : '') }));
  const picked = await read({ rows: twelve,
    keepQuestions: [{ col: mainCol, question: 'Which group is it?', columns: ['main_animal_group'],
      kinds: ['Group 0', 'Group 1', 'Group 2', 'Group 3', 'Group 4', 'Group 5', 'Group 6'].map((name) => ({ name, definition: '' })) }] });
  check('but a question that picked seven of a column\'s twelve values is not retired', (picked.retired || []).length, 0);
}

console.log('\n  a label is asked however long its words; a sentence is not; a braced or quoted cell is one column, listed once');
{
  const asks = (vals, n = 200) => {
    const rs = Array.from({ length: n }, (_, i) => ({ name: 'Place ' + (i + 1), kind: vals[i % vals.length] }));
    const p = E.textColumns(rs, ['kind'], { nameCol: 'name' }).passed.find((x) => x.column === 'kind') || {};
    return Boolean(p.asksItself);
  };
  check('four forest types of four words each are labels', asks(['Tropical Wet Evergreen Rainforest', 'Tropical Semi Evergreen Forest',
    'Tropical Moist Deciduous Forest', 'Montane Subtropical Broadleaved Forest']), true);
  check('one long status among short ones does not refuse the column',
    asks(['Least Concern', 'Endangered', 'Critically Endangered (Possibly Extinct in the Wild)']), true);
  check('three repeated sentences are not a question', asks(['Recorded at dawn beside the old tank where the path turns north towards the village fields',
    'Recorded at dusk under the banyan tree that stands behind the primary school on the main road',
    'Recorded at noon along the canal bund where the fishermen keep their boats through the monsoon']), false);
  check('a column that holds two values on a few places is not asked as written (Cubbon Park\'s categories)',
    asks([...Array(17).fill('Nature'), ...Array(10).fill('Others'), 'Civic', 'Civic', 'Activities', 'Activities,Nature', 'Civic,Nature', 'Nature,Civic'], 33), false);
  check('nor when a database wrote the cells in braces',
    asks([...Array(17).fill('{Nature}'), ...Array(10).fill('{Others}'), '{Civic}', '{Civic}', '{Activities}', '{Activities,Nature}', '{Civic,Nature}', '{Nature,Civic}'], 33), false);
  check('a label with a comma in it is still a label', asks(['Forest, wet', 'Grassland', 'Wetland', 'Scrub', 'Farmland']), true);
  const layerOf = (cellOf) => {
    const kinds = ['Nature', 'Culture', 'Water'];
    const feats = Array.from({ length: 150 }, (_, i) => ({ properties: { theme: cellOf(kinds[i % 3]), pattern_1: kinds[i % 3] } }));
    return LABELS.askedAsAQuestion({ keyLabels: { pattern_1: 'What is this place about?' }, keyColumns: { pattern_1: ['theme'] } }, 'theme', feats);
  };
  check('a database\'s {Nature} is that question\'s column', layerOf((k) => '{' + k + '}'), 'What is this place about?');
  check('a sheet\'s quoted "Nature" is too', layerOf((k) => '"' + k + '"'), 'What is this place about?');
  check('a plain cell still is', layerOf((k) => k), 'What is this place about?');
  check('and a cell that says something else is not', layerOf((k) => k === 'Water' ? 'River' : k), '');
}

console.log('\n  a list column whose first entry is a question\'s answer is that question again (Mithun, 4 Dec 2026)');
{
  const MAIN = ['Birds', 'Frogs', 'Mammals', 'Insects'];
  const feats = Array.from({ length: 75 }, (_, i) => {
    const m = MAIN[i % 4];
    return { properties: { main_animal_group: m, pattern_1: m,
      animal_groups: i % 7 === 0 ? m + '; Insects' : m, habitat: ['Forest', 'Farmland', 'Wetland'][i % 3] } };
  });
  const L = { keyLabels: { pattern_1: 'What main animal group is heard here?' }, keyColumns: { pattern_1: ['main_animal_group'] } };
  check('"Animal groups" (Birds; Insects …) is not offered beside "Main animal group"', LABELS.askedAsAQuestion(L, 'animal_groups', feats), 'What main animal group is heard here?');
  check('the column the question was read from is not either', LABELS.askedAsAQuestion(L, 'main_animal_group', feats), 'What main animal group is heard here?');
  check('a column that sorts the places another way is still offered', LABELS.askedAsAQuestion(L, 'habitat', feats), '');
  check('a question the owner hid gives both columns their keys back',
    [LABELS.askedAsAQuestion(Object.assign({ hiddenKeys: ['pattern_1'] }, L), 'animal_groups', feats)], ['']);
  const loose = feats.map((f, i) => ({ properties: Object.assign({}, f.properties, { animal_groups: i % 3 ? f.properties.animal_groups : 'Fish' }) }));
  check('agreeing on two places in three is not the same key', LABELS.askedAsAQuestion(L, 'animal_groups', loose), '');
}

console.log('\n  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exitCode = 1;
