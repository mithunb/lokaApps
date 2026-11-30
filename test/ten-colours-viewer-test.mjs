/* Run me with: node test/run.mjs — or on my own with node.
 *
 * Ten answers are DRAWN, not only allowed (Mithun, 30 Nov 2026: "extend the
 * number of answers limit to 10 instead of 8 so that 'What is this place used
 * for?' is shown"). The server had been raised to ten while the viewer still
 * drew eight — a key's ninth and tenth answers were folded into the grey
 * "other", and Standard mode's seven colours repeated from the eighth answer
 * on. Every path a visitor sees is checked here with the page's own functions,
 * lifted and run: a key of ten values, a question of ten answers, the map's
 * key, the cluster rings, the phone's chip.
 *
 * And nothing moved for an atlas already on a map: the first seven or eight
 * colours of each list are exactly what they were, in order. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const MC = require(ROOT + '/atlas/map-colours.js');
const LR = require(ROOT + '/atlas/label-rules.js');
globalThis.LokaLabelRules = LR;
const IM = require(ROOT + '/atlas/insight-mode.js');
const js = fs.readFileSync(ROOT + '/atlas/atlas.js', 'utf8');
const imSrc = fs.readFileSync(ROOT + '/atlas/insight-mode.js', 'utf8');

let pass = 0, fail = 0;
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log('  ' + (ok ? 'PASS' : 'FAIL') + '  ' + label +
    (ok ? '' : '\n        got  ' + JSON.stringify(got) + '\n        want ' + JSON.stringify(want)));
}
const allDifferent = (list) => new Set(list).size === list.length;

/* ---- what was there before this change, pinned ---- */
console.log('\n  an atlas already on a map keeps every colour it had');
check('the key colours: the first eight are byte-identical, in order',
  MC.KEY_COLORS.slice(0, 8), ['#332288', '#999933', '#44AA99', '#AA4499', '#117733', '#882255', '#88CCEE', '#DDCC77']);
check('Standard mode\'s answer colours: the first seven are byte-identical, in order',
  IM.PAL ? IM.PAL.slice(0, 7) : null, ['#2A6B41', '#3A7FA1', '#E9A237', '#8A5A9E', '#B5541B', '#C9402B', '#6E8B3D']);
check('both lists now hold ten, and no colour is used twice',
  [MC.KEY_COLORS.length, allDifferent(MC.KEY_COLORS), IM.PAL.length, allDifferent(IM.PAL)], [10, true, 10, true]);
check('and the greys stay apart from the answers (the "other"/"Doesn\'t say" mark)',
  [MC.KEY_COLORS.indexOf(MC.KEY_OTHER), IM.PAL.indexOf('#CFCBC2'), IM.PAL.indexOf('#B8B3A9')], [-1, -1, -1]);

/* ---- the viewer's own key: ten values, ten colours ---- */
console.log('\n  a plain key of ten values (atlas.js keyKindColor, lifted and run)');
function constant(name) {
  const m = js.match(new RegExp('\\n  var ' + name + ' = [^;]*;'));
  if (!m) throw new Error('no var ' + name);
  return m[0] + '\n';
}
function fn(name) {
  const i = js.indexOf('\n  function ' + name + '(');
  if (i < 0) throw new Error('no function ' + name);
  return js.slice(i, js.indexOf('\n  }\n', i) + 4) + '\n';
}
const keyLib = new Function('LokaLabelRules', 'MAP_COLOURS',
  'var KEY_COLORS = MAP_COLOURS.KEY_COLORS, KEY_OTHER = MAP_COLOURS.KEY_OTHER;\n' +
  constant('KEY_MAX') + constant('KEY_CAP') + fn('keyKindColor') +
  'return { keyKindColor: keyKindColor, KEY_MAX: KEY_MAX, KEY_CAP: KEY_CAP };')(LR, MC);
check('the viewer draws as many answers as a key may offer (KEY_MAX is KEY_CAP)',
  [keyLib.KEY_MAX, keyLib.KEY_CAP], [10, 10]);
const tenKinds = Array.from({ length: 10 }, (_, k) => 'Kind ' + (k + 1));
const colours = tenKinds.map((_, i) => keyLib.keyKindColor({ id: 'L' }, { kept: tenKinds }, 0, i));
check('ten values, ten different colours, none of them the grey "other"',
  [colours.length, allDifferent(colours), colours.includes(MC.KEY_OTHER)], [10, true, false]);
check('…and they are the palette\'s own ten, in order', colours, MC.KEY_COLORS);
check('a committed layer still wears the colours it was committed with',
  keyLib.keyKindColor({ id: 'L', markers: { 'Kind 3': { color: '#123456' } } }, { kept: tenKinds, committed: true }, 0, 2), '#123456');
check('a number key still runs light to dark, not through the answer colours',
  keyLib.keyKindColor({ id: 'L' }, { kept: ['0–2', '2–4', '4–6'], ranges: [1, 2, 3] }, 0, 1), LR.rampColors(3)[1]);

/* ---- Standard mode: a question of ten answers ---- */
console.log('\n  a question with ten answers in Standard mode (insight-mode.js, run)');
const ANS = ['Worship', 'Trade', 'School', 'Transport', 'Food', 'Rest', 'Play', 'Farm', 'Craft', 'Health'];
const feats = Array.from({ length: 200 }, (_, i) => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [73.9 + i / 1000, 15.5 + i / 1000] },
  properties: { name: 'Place ' + (i + 1), pattern_1: i < 190 ? ANS[i % ANS.length] : '' },
}));
const layer = {
  id: 'places', group: 'userdata', type: 'marker', source: 'user-places.geojson', userLayer: true,
  keyLabels: { pattern_1: 'What is this place used for?' },
  keyKinds: { pattern_1: ANS.map((name) => ({ name, definition: '' })) },
  popup: { title: 'name', fields: [] },
};
const st = IM.stats(layer, feats, 'pattern_1');
check('all ten answers are counted', st.answers.length, 10);
check('and no two of them wear the same colour', allDifferent(st.answers.map((a) => a.color)), true);
check('…which are Standard mode\'s own ten, in order', st.answers.map((a) => a.color), IM.PAL);

const lent = [];
const vapi = {
  esc: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  el: () => ({}), data: () => ({ features: feats }), markers: () => [], locPinEl: () => ({}),
  setLayerVisible() {}, onPhone: () => false, colourDiscs: (c) => lent.push(c),
};
const v = IM.viewer(IM.defaultInsight(layer), vapi);
const X = v.layers([layer])[0];
v.ready();
v.state.open = 'pattern_1'; v.state.filter = null; v.state.keyFolded = false;
const chips = v.chipsHTML();
check('the map\'s key lists every one of the ten answers, with no "+ n more"',
  [ANS.filter((a) => chips.indexOf('>' + a + '<') >= 0).length, /more<\/li>/.test(chips)], [10, false]);
check('every answer\'s swatch is its own colour', st.answers.filter((a) => chips.indexOf('background:' + a.color) >= 0).length, 10);
const disc = v.discColouring();
check('the cluster rings give each of the ten an arc of its own; only the blanks pool',
  [disc.colours.length, allDifferent(disc.colours), disc.pool], [10, true, 'Doesn’t say']);
check('a place with no answer falls into the slot past the last answer', disc.slotOf(X, feats[199]), 10);
check('…and the tenth answer has a slot of its own, not the pool',
  disc.slotOf(X, feats.find((f) => f.properties.pattern_1 === ANS[9])), 9);
check('the map\'s disc draws as many slots as the key colours (atlas.js DISC_SLOTS)',
  /var DISC_SLOTS = 10;/.test(js), true);
/* "+ n more" is reachable now only by a layer settled long ago with more than
   ten answers; a reading cannot make one (the server names ten at most). */
check('nothing else in Standard mode counts answers in sixes or eights',
  [/var KEY_MAX = 10;/.test(imSrc), /slice\(0, 6\)/.test(imSrc), /PAL\[i % PAL\.length\]/.test(imSrc)], [true, false, true]);

console.log('\n  ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
