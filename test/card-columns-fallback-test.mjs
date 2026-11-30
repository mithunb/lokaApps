/* A card never opens with a name and nothing under it because nobody chose its
   columns (30 Nov 2026: the model's proposal for a first upload left the card's
   columns out, and 312 places showed only their names).

   Two nets: the stanza builder shows the rows' own readable columns when the
   list is ABSENT, and the upload door fills what the model left out. An owner
   who chose none (an empty list) keeps a name-only card. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
function popupOf(spec) {
  const out = buildFragment(Object.assign({ kind: 'markers', label: 'Sites', group: 'userdata' }, spec), feats, []);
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
check('never coordinates, numbers, bare links or a question\'s answers',
  none.fields.filter((c) => /^(latitude|longitude|count|link|pattern_1)$/.test(c)), []);
check('a list column is drawn as tags', none.types[none.fields.indexOf('animals')], 'tags');
check('an owner who chose none keeps a name-only card', popupOf({ popupTitleColumn: 'name', popupColumns: [] }).fields, []);
check('a chosen list is used as given', popupOf({ popupTitleColumn: 'name', popupColumns: ['habitat'] }).fields, ['habitat']);
const bare = popupOf({});
check('no title and no list: both are found, as before', [!!bare.title, bare.fields.length > 0], [true, true]);

console.log('\n  the upload door fills what the model left out');
const src = fs.readFileSync(path.join(ROOT, 'api/apps/atlas.js'), 'utf8');
const at = src.indexOf('What the model leaves out, the plain rules fill in.');
const block = at < 0 ? '' : src.slice(at, at + 1800);
check('only on a first upload, never over an owner\'s own list', /if \(!session\.replacingSpec && session\.spec/.test(block), true);
check('columns the file does not have are dropped', /\.filter\(\(c\) => columns\.includes\(c\)\)/.test(block), true);
check('none left: the no-model picker chooses', /named\.length \? named\s*:\s*pickPopupColumns\(profiles,/.test(block), true);

console.log('\n  ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
