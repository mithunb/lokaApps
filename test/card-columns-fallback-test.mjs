/* A card never opens with a name and nothing under it because nobody chose its
   columns (30 Nov 2026: the model's proposal for a first upload left the card's
   columns out, and 312 places showed only their names).

   Two nets: the stanza builder shows the rows' own readable columns when the
   list is ABSENT, and the upload door fills what the model left out. An owner
   who chose none (an empty list) keeps a name-only card. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { buildFragment } from '../api/lib/fragment.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log('  FAIL ' + name + '  (got ' + JSON.stringify(got) + ', wanted ' + JSON.stringify(want) + ')'); }
}
const feats = Array.from({ length: 12 }, (_, i) => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [77 + i / 100, 12 + i / 100] },
  properties: { name: 'Site ' + (i + 1), latitude: 12 + i / 100, longitude: 77 + i / 100,
    habitat: i % 2 ? 'Wetland' : 'Dry forest', animals: 'Shikra; Purple Sunbird; Indian Robin',
    count: String(i + 1), link: 'https://example.test/p/' + i, pattern_1: 'Forest' },
}));
function popupOf(spec, on) {
  const out = buildFragment(Object.assign({ kind: 'markers', label: 'Sites', group: 'userdata' }, spec), on || feats, []);
  // the stanza is wherever the builder puts it; find the object that carries a popup
  let found = null;
  (function walk(o, depth) {
    if (found || !o || typeof o !== 'object' || depth > 4) return;
    if (o.popup && typeof o.popup === 'object' && Array.isArray(o.popup.fields)) { found = o.popup; return; }
    Object.keys(o).forEach((k) => { if (k !== 'features' && k !== 'geojson') walk(o[k], depth + 1); });
  })(out, 0);
  const p = found || { fields: [] };
  return { title: p.title || null, fields: p.fields.map((f) => f.property), types: p.fields.map((f) => f.type || '') };
}

console.log('\n  the stanza builder');
const none = popupOf({ popupTitleColumn: 'name' });
check('a title and no list of columns: the card still shows the readable columns', none.fields.length > 0, true);
check('the title is kept, and is not repeated as a line', [none.title, none.fields.indexOf('name')], ['name', -1]);
check('never coordinates, bare links or a question\'s answers',
  none.fields.filter((c) => /^(latitude|longitude|link|pattern_1)$/.test(c)), []);
check('a number column IS shown — a count is information about the place', none.fields.includes('count'), true);
check('a list column is drawn as tags', none.types[none.fields.indexOf('animals')], 'tags');
check('tags come after the plain lines', none.fields.indexOf('animals'), none.fields.length - 1);
check('no five-column cap: every readable column is there', none.fields.slice().sort(), ['animals', 'count', 'habitat']);
check('an owner who chose none keeps a name-only card', popupOf({ popupTitleColumn: 'name', popupColumns: [] }).fields, []);
check('a chosen list is used as given', popupOf({ popupTitleColumn: 'name', popupColumns: ['habitat'] }).fields, ['habitat']);
const bare = popupOf({});
check('no title and no list: both are found, as before', [!!bare.title, bare.fields.length > 0], [true, true]);

console.log('\n  a card is not a place to leak ids, codes, tokens and handles');
/* The default card is chosen by the shared rule (atlas/label-rules.js
   whyNotOnCard), so the NAME of a column cannot be what decides: "ref",
   "code" and "handle" say nothing, and a column of notes is all-different
   too. The values decide; real words (anything with a space in it) are safe. */
const LR = createRequire(import.meta.url)(path.join(ROOT, 'atlas/label-rules.js'));
const secretFeats = Array.from({ length: 12 }, (_, i) => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [77 + i / 100, 12 + i / 100] },
  properties: {
    name: 'Site ' + (i + 1),
    ref: 'a1b21001c3d44e5f8a9bf100000000' + (10 + i),
    code: 'SITE-' + (1000 + i),
    handle: 'asha.rao' + i,
    edit_token: 'tok' + (i + 1),
    notes: 'A quiet corner where the stream turns, visit number ' + (i + 1),
    first_seen: '2024-03-0' + (1 + (i % 9)),
  },
}));
const vals = (c) => secretFeats.map((f) => f.properties[c]);
check('refused: a hash, a code, a handle, a token column — by what the cells hold, not by the name',
  ['ref', 'code', 'handle', 'edit_token'].map((c) => LR.whyNotOnCard(c, vals(c), { title: 'name' })), ['id', 'id', 'id', 'id']);
check('kept: notes nobody repeats, and a date', ['notes', 'first_seen'].map((c) => LR.whyNotOnCard(c, vals(c), { title: 'name' })), ['', '']);
check('a column of ordinary words that happen to be all different is not an id',
  LR.whyNotOnCard('variety', secretFeats.map((_, i) => 'Kalanamak ' + (i + 1)), { title: 'name' }), '');
check('the server and the viewer are handed the same list for this layer',
  LR.cardColumnsOf(secretFeats, { title: 'name' }).map((f) => f.property), ['notes', 'first_seen']);
check('and the stanza builder writes that same list', popupOf({ popupTitleColumn: 'name' }, secretFeats).fields, ['notes', 'first_seen']);

console.log('\n  LOKA\'s own data is composed, not listed: its card is untouched');
/* The repo's real Emergence atlas: its layer has no chosen columns and no
   fields, so both the builder's fallback and the viewer's healing could fire
   on it. They must not — the viewer draws a LOKA place the LOKA way — and the
   two agree because they ask the same test (label-rules lokaShapedRows). */
const EM = path.join(ROOT, 'test/fixtures/event-atlas/private-datasets/emergence-festival-of-future-cities');
const emMan = JSON.parse(fs.readFileSync(path.join(EM, 'manifest.local.json'), 'utf8'));
const emLayer = (emMan.layers || []).find((L) => L.spec && L.source && fs.existsSync(path.join(EM, L.source)));
const emFeats = JSON.parse(fs.readFileSync(path.join(EM, emLayer.source), 'utf8')).features;
check('the fixture is the shape this is about: LOKA-shaped, nobody chose its columns, and its stanza has no fields',
  [LR.lokaShapedRows(emFeats), Array.isArray(emLayer.spec.popupColumns), ((emLayer.popup || {}).fields || []).length], [true, false, 0]);
const em = popupOf(emLayer.spec, emFeats);
check('its card is exactly the card it has today — the same five rows, in the same order, with the same types',
  [em.title, em.fields, em.types], ['loka_name', ['categories', 'labels', 'description', 'festival_comment', 'created_by'], ['tags', 'tags', '', '', '']]);
check('no photo column is repeated as a row, and no engine column is on it',
  em.fields.filter((c) => /photo|thumbnail|chars|likes|comments_count|spaces/.test(c)), []);

console.log('\n  the upload door fills what the model left out');
const src = fs.readFileSync(path.join(ROOT, 'api/apps/atlas.js'), 'utf8');
const at = src.indexOf('What the model leaves out, the plain rules fill in.');
const block = at < 0 ? '' : src.slice(at, at + 1800);
check('only on a first upload, never over an owner\'s own list', /if \(!session\.replacingSpec && session\.spec/.test(block), true);
check('columns the file does not have are dropped', /\.filter\(\(c\) => columns\.includes\(c\)\)/.test(block), true);
check('none left: the no-model picker chooses', /named\.length \? named\s*:\s*pickPopupColumns\(profiles,/.test(block), true);

console.log('\n  ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
