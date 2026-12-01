/* The one-time check of what atlases already settled on
 * (deploy/check-settled-questions.mjs), on a throwaway folder of made-up
 * atlases — never on anybody's real data, and never on the network: the model
 * is a stand-in that says yes, no, or cannot be reached.
 *
 * What is checked: a dry run says what would go and writes nothing; --apply
 * takes exactly that question off the map and leaves the rest of the atlas as
 * it was (a gap in the numbering, the other question untouched, the owner's
 * settings lightened, a backup on disk); a second --apply does nothing; a
 * question whose fate rested on the model is reported as such and kept when
 * the model says no; the deoria atlas is never opened; and the columns the
 * script leaves on a layer are the ones a reading's own shaping would leave.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as QUEUE from '../api/lib/atlas/questions-queue.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const RULES = createRequire(import.meta.url)(path.join(ROOT, 'atlas', 'reading-rules.js'));
const SCRIPT = path.join(ROOT, 'deploy', 'check-settled-questions.mjs');

let pass = 0, fail = 0;
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log('  ' + (ok ? 'PASS' : 'FAIL') + '  ' + label +
    (ok ? '' : '\n        got  ' + JSON.stringify(got) + '\n        want ' + JSON.stringify(want)));
}
function ok(label, got) { check(label, !!got, true); }

/* ---------------- a throwaway folder of atlases ---------------- */

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'settled-check-'));
const ROOTS = path.join(TMP, 'private-datasets');
const readJSON = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

function makeAtlas(slug, { layer, features, local = {} }) {
  const dir = path.join(ROOTS, slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ id: slug, title: slug, layers: [] }, null, 1));
  fs.writeFileSync(path.join(dir, layer.source), JSON.stringify({ type: 'FeatureCollection', features }));
  fs.writeFileSync(path.join(dir, 'manifest.local.json'),
    JSON.stringify(Object.assign({ layers: [layer] }, local), null, 1));
  return dir;
}
const pointFor = (r) => ({ type: 'Feature', properties: r,
  geometry: { type: 'Point', coordinates: [Number(r.longitude) || 76.9, Number(r.latitude) || 8.5] } });

/* (1) the live species shape: a question read from a list of species whose
   five answers leave a third of the places with nothing, and a second question
   read from a description, which no rule touches. */
const LIVE = readJSON(path.join(ROOT, 'test/fixtures/live-species.json'));
const WHERE = ['A quiet site at the forest edge, recorded at dawn by the stream',
  'Open fields beside the village, recorded in the evening near the pond',
  'Dense wet forest on the slope, recorded at night after heavy rain'];
const KINDS2 = [{ name: 'Forest', definition: 'Sites in forest' },
  { name: 'Fields', definition: 'Sites in open fields' },
  { name: 'Wet forest', definition: 'Sites in wet forest' }];
const speciesRows = LIVE.rows.map((r, i) => Object.assign({}, r, {
  notes: WHERE[i % 3], pattern_2: KINDS2[i % 3].name, pattern_2_why: 'the words of the note',
}));
const speciesLayer = {
  id: 'user-species', label: 'Sound sites', source: 'user-species.geojson', type: 'categories',
  group: 'userdata', popup: { title: 'name', fields: ['name', 'scientific_names'] },
  hiddenKeys: ['pattern_1'],
  keyLabels: { pattern_1: LIVE.question, pattern_2: 'What is this place like?' },
  keyKinds: { pattern_1: LIVE.kinds, pattern_2: KINDS2 },
  keyColumns: { pattern_1: ['scientific_names'], pattern_2: ['notes'] },
  keyNouns: { pattern_1: 'species', pattern_2: 'place' },
  schema: RULES.schemaFor(speciesRows),
};
const SPECIES = makeAtlas('species-demo-atlas', {
  layer: speciesLayer, features: speciesRows.map(pointFor),
  local: {
    mode: { name: 'standard', order: ['pattern_1', 'pattern_2'], shown: { pattern_1: true, pattern_2: true },
      story: { sentences: [{ text: 'A sentence about the species.', questions: ['pattern_1'] },
        { text: 'A sentence about both.', questions: ['pattern_1', 'pattern_2'] }] } },
    modeKept: { explore: { order: ['pattern_2', 'pattern_1'], shown: { pattern_1: true }, tagColumn: 'pattern_1', buttonsSig: 'x' } },
  },
});

/* (2) a Divar-shaped labels layer: seven answers, and most places left out
   holding labels about something else. The counting fails, so the small
   yes/no call decides — and when it says no, the question stands. */
const ANSWERED = ['market', 'school', 'clinic', 'temple', 'jetty', 'field', 'well'];
const OTHER = ['mangrove', 'bund', 'sluice', 'khazan', 'mudflat', 'saltpan', 'creek', 'embankment',
  'poiem', 'floodgate'];
const labelRows = [];
for (let i = 0; i < 70; i++) {
  if (i < 14) {
    const a = ANSWERED[i % 7];
    labelRows.push({ name: 'Plot ' + (i + 1), labels: a + '; ' + OTHER[i % 10],
      pattern_1: a[0].toUpperCase() + a.slice(1), pattern_1_why: a });
  } else {
    labelRows.push({ name: 'Plot ' + (i + 1),
      labels: OTHER[i % 10] + '; ' + OTHER[(i + 5) % 10], pattern_1: '', pattern_1_why: '' });
  }
}
const labelsLayer = {
  id: 'user-labels', label: 'Khazan plots', source: 'user-labels.geojson', type: 'categories',
  group: 'userdata', popup: { title: 'name', fields: ['name', 'labels'] },
  keyLabels: { pattern_1: 'What is this place used for?' },
  keyKinds: { pattern_1: ANSWERED.map((a) => ({ name: a[0].toUpperCase() + a.slice(1), definition: 'Places used as a ' + a })) },
  keyColumns: { pattern_1: ['labels'] },
};
makeAtlas('labels-demo-atlas', { layer: labelsLayer, features: labelRows.map(pointFor) });

/* (3) an atlas named after the one that is never touched. Its places are not
   even valid JSON, so opening it at all would be loud. */
const deoriaDir = path.join(ROOTS, 'deoria-bioregion');
fs.mkdirSync(deoriaDir, { recursive: true });
fs.writeFileSync(path.join(deoriaDir, 'manifest.json'), JSON.stringify({ id: 'deoria-bioregion', layers: [] }));
fs.writeFileSync(path.join(deoriaDir, 'manifest.local.json'), JSON.stringify({ layers: [Object.assign({}, speciesLayer, { source: 'user-deoria.geojson' })] }, null, 1));
fs.writeFileSync(path.join(deoriaDir, 'user-deoria.geojson'), 'NOT JSON AT ALL');

/* ---------------- running it ---------------- */

function run(args) {
  const r = spawnSync(process.execPath, [SCRIPT, '--root', ROOTS, ...args],
    { encoding: 'utf8', env: Object.assign({}, process.env, { LOKA_DATA_DIR: TMP }) });
  return { out: (r.stdout || '') + (r.stderr || ''), code: r.status };
}
const stateOf = (slug, layer, source) => {
  const dir = path.join(ROOTS, slug);
  return JSON.stringify([readJSON(path.join(dir, 'manifest.local.json')),
    fs.readFileSync(path.join(dir, source), 'utf8')]);
};
const jsonAt = path.join(TMP, 'out.json');

console.log('A dry run says what would go, and writes nothing');
const before = stateOf('species-demo-atlas', 'user-species', 'user-species.geojson');
const dry = run(['--only', 'species-demo-atlas', '--stub', 'yes', '--json', jsonAt]);
check('it ends well', dry.code, 0);
ok('it says the species question would be taken off the map', /WOULD RETIRE .*kind of species/.test(dry.out));
ok('it says what it counted', /counted: \d+ of the \d+ places/.test(dry.out));
ok('it names the things it showed the model', /shown to the model: .*these are what the question is about/.test(dry.out));
ok('the other question is kept', /kept .*What is this place like/.test(dry.out));
check('nothing on disk moved', stateOf('species-demo-atlas', 'user-species', 'user-species.geojson'), before);
const report = readJSON(jsonAt);
check('the summary counts one question', [report.wouldRetire, report.retired, report.apply], [1, 0, false]);
check('and names its column', report.atlases[0].layers[0].retire.map((r) => r.col), ['pattern_1']);

console.log('--apply takes that one question off the map, and only that');
const applied = run(['--apply', '--only', 'species-demo-atlas', '--stub', 'yes']);
check('it ends well', applied.code, 0);
const local = readJSON(path.join(ROOTS, 'species-demo-atlas', 'manifest.local.json'));
const L = local.layers[0];
check('the question, its kinds, its column and its noun are gone; the other stays',
  [Object.keys(L.keyLabels), Object.keys(L.keyKinds), Object.keys(L.keyColumns), Object.keys(L.keyNouns)],
  [['pattern_2'], ['pattern_2'], ['pattern_2'], ['pattern_2']]);
check('its number is remembered, never to be worn again', L.retiredKeys, ['pattern_1']);
check('the other question keeps its own number — a gap, never a renumbering', Object.keys(L.keyLabels), ['pattern_2']);
const rowsNow = readJSON(path.join(ROOTS, 'species-demo-atlas', 'user-species.geojson'))
  .features.map((f) => f.properties);
check('the answer and the words under it are off every place',
  [rowsNow.some((r) => 'pattern_1' in r), rowsNow.some((r) => 'pattern_1_why' in r),
    rowsNow.every((r) => 'pattern_2' in r && 'scientific_names' in r)], [false, false, true]);
check('the owner\'s settings let go of it and keep the rest',
  [local.mode.order, local.mode.shown, local.mode.story.sentences.map((s) => s.questions)],
  [['pattern_2'], { pattern_2: true }, [['pattern_2']]]);
check('the settings kept aside, and an Explore grouped by it, let go too',
  [local.modeKept.explore.order, 'tagColumn' in local.modeKept.explore, 'buttonsSig' in local.modeKept.explore],
  [['pattern_2'], false, false]);
check('the layer\'s hidden keys let go of it', L.hiddenKeys, []);
const backups = fs.readdirSync(path.join(TMP, 'backups'));
const mine = backups.find((f) => f.startsWith('species-demo-atlas--'));
check('a folder holding the settings file and the layer file was made first',
  mine ? fs.readdirSync(path.join(TMP, 'backups', mine)).sort() : [],
  ['manifest.local.json', 'user-species.geojson', 'where.json']);
ok('and the usual history copy too', fs.readdirSync(path.join(ROOTS, 'species-demo-atlas', '.history')).length > 0);

console.log('The columns left are the ones a reading\'s own shaping would leave');
const asRead = RULES.shapeReading(rowsNow, [{ question: 'What is this place like?', col: 'pattern_2',
  counts: KINDS2, columns: ['notes'], noun: 'place', categories: rowsNow.map((r) => r.pattern_2),
  why: rowsNow.map(() => ['the words of the note']) }], { taken: ['pattern_1'] });
check('the same question columns, named the same way',
  [Object.keys(asRead.keyLabels), Object.keys(asRead.keyKinds), Object.keys(asRead.keyColumns)],
  [Object.keys(L.keyLabels), Object.keys(L.keyKinds), Object.keys(L.keyColumns)]);
check('and no place carries a column the reading would not write',
  Object.keys(rowsNow[0]).filter((c) => RULES.isAnswerColumn(c)).sort(),
  Object.keys(asRead.rows[0]).filter((c) => RULES.isAnswerColumn(c)).sort());

console.log('A second --apply has nothing left to do');
const after = stateOf('species-demo-atlas', 'user-species', 'user-species.geojson');
const again = run(['--apply', '--only', 'species-demo-atlas', '--stub', 'yes']);
ok('it says so', /0 questions taken off the map/.test(again.out));
check('and nothing on disk moved', stateOf('species-demo-atlas', 'user-species', 'user-species.geojson'), after);

console.log('A question whose fate rests on the model, and the model says no');
const labels = run(['--only', 'labels-demo-atlas', '--stub', 'no', '--json', jsonAt]);
ok('it is kept', /kept .*What is this place used for/.test(labels.out));
ok('and reported as one the model decided', /rested on the model: .*used for.*about something else/.test(labels.out));
const labelReport = readJSON(jsonAt);
check('nothing would go', [labelReport.wouldRetire, labelReport.atlases[0].layers[0].rested.length], [0, 1]);

console.log('The model unreachable: nothing is taken off the map');
const unreachable = run(['--only', 'labels-demo-atlas', '--stub', 'unreachable', '--json', jsonAt]);
ok('it says the model could not be reached', /model could not be reached/.test(unreachable.out));
check('and retires nothing', readJSON(jsonAt).wouldRetire, 0);

/* A dry run also says what a FIRST reading would do today that an older one
   did not: the plain columns it would ask as they are written, and the key
   that stops being listed because a question already IS that column. */
console.log('A dry run says which columns would now be asked as written');
{
  const { soundSites } = await import('./fixtures/sound-sites.mjs');
  const sites = soundSites();
  const sound = { id: 'user-sound', label: 'Sound sites', source: 'user-sound.geojson', type: 'categories',
    group: 'userdata', popup: { title: 'name', fields: ['name'] },
    keyLabels: { pattern_1: 'What is mainly heard at this place?' },
    keyKinds: { pattern_1: ['Birds', 'Mammals', 'Frogs', 'Insects'].map((name) => ({ name, definition: '' })) },
    keyColumns: { pattern_1: ['main_animal_group'] } };
  makeAtlas('sound-demo-atlas', { layer: sound,
    features: sites.map((r) => pointFor(Object.assign({}, r,
      { pattern_1: r.main_animal_group, pattern_1_why: r.main_animal_group }))) });
  const sound1 = run(['--only', 'sound-demo-atlas', '--stub', 'no', '--json', jsonAt]);
  check('it ends well', sound1.code, 0);
  ok('it names the column, its answers and how far they reach',
    /would now be asked as written: main_animal_group — Birds 60, Mammals 24, Frogs 24, Insects 12 \(reaches 120 of 120 places\)/.test(sound1.out));
  ok('and says which key stops being listed on its own',
    /no longer a key of its own: main_animal_group — .What is mainly heard at this place\?. is that column/.test(sound1.out));
  const soundReport = readJSON(jsonAt);
  check('the same in the file a machine reads',
    [soundReport.atlases[0].layers[0].wouldAsk.map((w) => w.column), soundReport.atlases[0].layers[0].keysNowHidden.map((h) => h.col), soundReport.wouldRetire],
    [['main_animal_group'], ['pattern_1'], 0]);
  // and a sheet with no such column says nothing of the kind
  const species = run(['--only', 'species-demo-atlas', '--stub', 'yes', '--json', jsonAt]);
  ok('a sheet with no tidy column of its own says nothing of the kind', /would now be asked as written/.test(species.out) === false);
  const applied2 = run(['--apply', '--only', 'sound-demo-atlas', '--stub', 'no']);
  ok('and --apply never says it: that run only takes questions off a map',
    applied2.code === 0 && /would now be asked as written/.test(applied2.out) === false);
}

console.log('The deoria atlas is never opened');
const all = run(['--stub', 'no', '--json', jsonAt]);
check('it ends well — its unreadable places were never read', all.code, 0);
ok('it is never named in what the run prints, because it was never looked at', /deoria/.test(all.out) === false);
const allReport = readJSON(jsonAt);
check('skipped by the standing rule', allReport.skipped.map((s) => s.slug), ['deoria-bioregion']);
check('and no atlas of that name was looked at', allReport.atlases.some((a) => a.slug.includes('deoria')), false);

console.log('A backup holds everything the run rewrites, and --restore puts it back');
const KEPT_DIR = path.join(TMP, 'question-answers');
fs.mkdirSync(KEPT_DIR, { recursive: true });
const keptFile = path.join(KEPT_DIR, 'labels-demo-atlas--user-labels.json');
const keptCopy = { sig: 'whatever', keyLabels: { pattern_1: 'What is this place used for?' },
  keyKinds: { pattern_1: labelsLayer.keyKinds.pattern_1 }, keyColumns: { pattern_1: ['labels'] },
  keyNouns: { pattern_1: 'use' },
  answers: labelRows.map((r) => ({ pattern_1: r.pattern_1, pattern_1_why: r.pattern_1_why })) };
fs.writeFileSync(keptFile, JSON.stringify(keptCopy));
const treeBefore = stateOf('labels-demo-atlas', 'user-labels', 'user-labels.geojson') + fs.readFileSync(keptFile, 'utf8');
const retiredRun = run(['--apply', '--only', 'labels-demo-atlas', '--stub', 'yes']);
const folder = (retiredRun.out.match(/copied first to (\S+)/) || [])[1];
ok('the backup folder is named in the output', !!folder);
check('it holds the settings, the layer file and the kept answers',
  fs.readdirSync(folder).sort(),
  ['answers--labels-demo-atlas--user-labels.json', 'manifest.local.json', 'user-labels.geojson', 'where.json']);
const keptNow = readJSON(keptFile);
check('the kept copy no longer carries the retired question or its answers',
  [Object.keys(keptNow.keyLabels || {}), Object.keys(keptNow.keyKinds || {}),
    keptNow.answers.some((a) => 'pattern_1' in a || 'pattern_1_why' in a), keptNow.retiredKeys],
  [[], [], false, ['pattern_1']]);
ok('the layer remembers the number, so nothing wears it again',
  readJSON(path.join(ROOTS, 'labels-demo-atlas', 'manifest.local.json')).layers[0].retiredKeys.includes('pattern_1'));
const back = run(['--restore', folder]);
check('--restore ends well', back.code, 0);
check('and the atlas, its places and the kept answers are byte for byte as they were',
  stateOf('labels-demo-atlas', 'user-labels', 'user-labels.geojson') + fs.readFileSync(keptFile, 'utf8'), treeBefore);

console.log('A question taken off the map cannot come back from the kept copy');
const asKept = QUEUE.withoutRetired(keptCopy, ['pattern_1']);
check('the helper the server and the script share takes it out',
  [Object.keys(asKept.keyLabels || {}), asKept.answers.every((a) => !('pattern_1' in a))], [[], true]);
const serverSrc = fs.readFileSync(path.join(ROOT, 'api', 'apps', 'atlas' + '.js'), 'utf8');
ok('and the server honours it when it puts kept answers back',
  /withoutRetired\(QUESTIONS\.loadAnswers\(dataset, layerId\),/.test(serverSrc));
ok('and when a reading takes up the questions a layer was last asked',
  /keptQuestions\(QUESTIONS\.loadAnswers\(dataset, layerId\), retiredOn\(/.test(serverSrc));

console.log('Nothing is read or written through a link');
const linkedDir = path.join(ROOTS, 'linked-demo-atlas');
fs.mkdirSync(linkedDir, { recursive: true });
fs.writeFileSync(path.join(linkedDir, 'manifest.json'), JSON.stringify({ id: 'linked-demo-atlas', layers: [] }));
const elsewhere = path.join(TMP, 'elsewhere');
fs.mkdirSync(elsewhere, { recursive: true });
fs.writeFileSync(path.join(elsewhere, 'user-species.geojson'),
  JSON.stringify({ type: 'FeatureCollection', features: speciesRows.map(pointFor) }));
fs.writeFileSync(path.join(linkedDir, 'manifest.local.json'),
  JSON.stringify({ layers: [Object.assign({}, speciesLayer)] }, null, 1));
fs.symlinkSync(path.join(elsewhere, 'user-species.geojson'), path.join(linkedDir, 'user-species.geojson'));
const outside = fs.readFileSync(path.join(elsewhere, 'user-species.geojson'), 'utf8');
const linked = run(['--apply', '--only', 'linked-demo-atlas', '--stub', 'yes']);
ok('the layer is left alone and said so', /left alone: user-species\.geojson is a link/.test(linked.out));
check('and the file at the other end is untouched',
  fs.readFileSync(path.join(elsewhere, 'user-species.geojson'), 'utf8'), outside);

console.log('A layer whose places cannot be read is named, not passed over');
const brokenDir = path.join(ROOTS, 'broken-demo-atlas');
fs.mkdirSync(brokenDir, { recursive: true });
fs.writeFileSync(path.join(brokenDir, 'manifest.json'), JSON.stringify({ id: 'broken-demo-atlas', layers: [] }));
fs.writeFileSync(path.join(brokenDir, 'manifest.local.json'), JSON.stringify({ layers: [speciesLayer] }, null, 1));
fs.writeFileSync(path.join(brokenDir, 'user-species.geojson'), 'NOT JSON');
const broken = run(['--only', 'broken-demo-atlas', '--stub', 'no']);
ok('it says which layer and why', /Sound sites — left alone: its places could not be read/.test(broken.out));

fs.rmSync(TMP, { recursive: true, force: true });
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
