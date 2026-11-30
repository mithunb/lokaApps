/* Run me with: node test/run.mjs — or on my own with node.
 *
 * A key holds TEN answers (Mithun, 30 Nov 2026: "extend the number of answers
 * limit to 10 instead of 8 so that 'What is this place used for?' is shown").
 * One capacity, kept in step everywhere it lives: the stanza builder's
 * palette, the marks the viewer draws, the legend's swatches, the reading's
 * own gate. The first seven colours are untouched, in the same order, so no
 * atlas already on a map changes colour. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { buildFragment, CATEGORY_COLORS, CATEGORY_SHAPES, MAX_CATEGORIES, CATEGORY_OTHER } from '../api/lib/fragment.js';
import { gateNames } from '../api/lib/atlas/enrich.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
// iconkit.js is a page's script: it hangs itself on `window`
globalThis.window = globalThis.window || globalThis;
require(ROOT + '/atlas/iconkit.js');
const ICONS = globalThis.window.LokaIcons || globalThis.LokaIcons;
let pass = 0, fail = 0;
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log('  ' + (ok ? 'PASS' : 'FAIL') + '  ' + label +
    (ok ? '' : '\n        got  ' + JSON.stringify(got) + '\n        want ' + JSON.stringify(want)));
}
const WAS = ['#C9402B', '#2A6B41', '#E9A237', '#3A7FA1', '#A39E94', '#26231F', '#B99A1C'];

console.log('\n  ten answers, and the seven that were there before are untouched');
check('the palette holds ten colours and ten shapes, and the capacity is ten',
  [CATEGORY_COLORS.length, CATEGORY_SHAPES.length, MAX_CATEGORIES], [10, 10, 10]);
check('the first seven colours are exactly what they were, in order', CATEGORY_COLORS.slice(0, 7), WAS);
check('no colour and no shape is used twice',
  [new Set(CATEGORY_COLORS).size, new Set(CATEGORY_SHAPES).size], [10, 10]);
check('the residual bucket keeps its warm grey, apart from every colour in the set',
  [CATEGORY_OTHER, CATEGORY_COLORS.includes(CATEGORY_OTHER)], ['#7a756c', false]);

console.log('\n  the marks the viewer draws say the same thing');
check('the viewer\'s own set is the builder\'s set — one palette, not two',
  [ICONS.colorForIndex ? CATEGORY_COLORS.map((_, i) => ICONS.colorForIndex(i)) : null,
    CATEGORY_SHAPES.map((_, i) => ICONS.shapeForIndex(i))], [CATEGORY_COLORS, CATEGORY_SHAPES]);
check('every one of the ten shapes is really drawn (not quietly a plain dot)',
  CATEGORY_SHAPES.map((s) => {
    const svg = ICONS.markSVG(s, '#123456', 14);
    return typeof svg === 'string' && svg.indexOf('#123456') >= 0;
  }).filter(Boolean).length, 10);
const drawn = CATEGORY_SHAPES.map((s) => ICONS.markSVG(s, '#123456', 14));
check('…and each is drawn differently from the others', new Set(drawn).size, 10);
const html = fs.readFileSync(path.join(ROOT, 'atlas/index.html'), 'utf8');
// (a plain "square" wears the legend's own box swatch, as it always has)
check('the legend has a swatch for every shape, the three new ones included',
  CATEGORY_SHAPES.filter((s) => s !== 'square' && html.indexOf('.leg-swatch.' + s + ' ') < 0), []);
const viewer = fs.readFileSync(path.join(ROOT, 'atlas/atlas.js'), 'utf8');
check('the viewer shows a key of ten answers (KEY_CAP)', /var KEY_CAP = 10;/.test(viewer), true);

console.log('\n  a column of twelve kinds: ten are named, the rest are "other"');
const values = Array.from({ length: 12 }, (_, k) => 'Kind ' + (k + 1));
const feats = Array.from({ length: 120 }, (_, i) => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [77 + i / 100, 12 + i / 100] },
  properties: { name: 'Place ' + (i + 1), use: values[i % values.length] },
}));
const out = buildFragment({ kind: 'category', label: 'Uses', group: 'userdata', categoryColumn: 'use', popupTitleColumn: 'name' }, feats, []);
let legend = null;
(function walk(o, d) {
  if (legend || !o || typeof o !== 'object' || d > 5) return;
  if (Array.isArray(o.legend)) { legend = o.legend; return; }
  Object.keys(o).forEach((k) => { if (k !== 'features') walk(o[k], d + 1); });
})(out, 0);
const named = (legend || []).filter((l) => l.label !== 'other');
check('ten answers are named and coloured, in the palette\'s order',
  [named.length, named.map((l) => l.color)], [10, CATEGORY_COLORS]);
check('each named answer has its own shape', named.map((l) => l.shape), CATEGORY_SHAPES);
check('the eleventh and twelfth fall into "other", in the warm grey',
  (legend || []).filter((l) => l.label === 'other').map((l) => l.color), [CATEGORY_OTHER]);

console.log('\n  the reading may find ten kinds, and no more');
const WORDS = ['Worship', 'Trade', 'School', 'Transport', 'Food', 'Rest', 'Play',
  'Farm', 'Craft', 'Health', 'Water', 'Sport', 'Music'];
const themes = WORDS.map((name, k) => ({ name, definition: 'Places for ' + name.toLowerCase(), examples: [k + 1, k + 14, k + 27] }));
const gated = gateNames(themes, { title: 'A map', listLength: 0, reserved: [] });
check('a finder that offers thirteen kinds has ten kept', gated.kept.length, 10);
check('…and the rest are said to have overflowed, not silently lost',
  gated.dropped.filter((d) => d.why === 'overflow').length, 3);
const enrich = fs.readFileSync(path.join(ROOT, 'api/lib/atlas/enrich.js'), 'utf8');
check('the finder is asked for as many as the places need and never more than ten',
  [/between ' \+ MIN_CATS \+ ' and ' \+ MAX_CATS \+ ' themes/.test(enrich), /const MAX_CATS = 10;/.test(enrich)], [true, true]);

console.log('\n  ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
