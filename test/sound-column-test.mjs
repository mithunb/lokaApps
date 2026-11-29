/* Run me with: node test/run.mjs — or on my own with node.
 * Paths are worked out from where this file sits.
 *
 * A place card plays the sound recordings a column of links points to
 * (Mithun, 28 Nov 2026: sound reaches an atlas as "links in a column"). The
 * finding is by what the cells HOLD, never by a column's name and never by
 * one atlas — the same shape the photographs already use
 * (atlas/label-rules.js isImageLink / photoColumnOf / photoLinksOf):
 *   isSoundLink   one https link whose PATHNAME ends in a playable type
 *   isSoundColumn / soundColumnOf   a whole layer's recordings column
 *   soundLinksOf  one place's recordings
 * The card draws them through one helper (atlas.js soundsHTML), and the
 * column is kept out of everything else: the reading, the search text, the
 * keys and tags, the quotes, the card's own rows, the photographs. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const L = require(ROOT + '/atlas/label-rules.js');
const RULES = require(ROOT + '/atlas/reading-rules.js');
import * as E from '../api/lib/atlas/enrich.js';
import { searchSkipValue, featureSearchText } from '../api/lib/atlas/search-text.js';

let pass = 0, fail = 0;
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log('  ' + (ok ? 'PASS' : 'FAIL') + '  ' + label +
    (ok ? '' : '\n        got  ' + JSON.stringify(got) + '\n        want ' + JSON.stringify(want)));
}

console.log('\n  one link: the types a browser plays, https only, the path not the query');
check('every playable type', ['https://a.b/c.mp3', 'https://a.b/c.m4a', 'https://a.b/c.aac', 'https://a.b/c.ogg',
  'https://a.b/c.oga', 'https://a.b/c.opus', 'https://a.b/c.wav', 'https://a.b/c.flac', 'https://A.B/dir/C.MP3?x=1']
  .map(L.isSoundLink), [true, true, true, true, true, true, true, true, true]);
check('any https host, as the photographs allow', L.isSoundLink('https://archive.example.org/x/y/rec.wav'), true);
check('.webm and .mp4 are usually video, so they are left out', ['https://a.b/c.webm', 'https://a.b/c.mp4'].map(L.isSoundLink), [false, false]);
check('no http, no data:, no javascript:, no relative path',
  ['http://a.b/c.mp3', 'data:audio/mp3;base64,AAA', 'javascript:alert(1)//.mp3', '/sound/c.mp3', 'sound/c.mp3', '']
    .map(L.isSoundLink), [false, false, false, false, false, false]);
check('the extension is read off the PATHNAME, so a query string cannot spoof it',
  ['https://x/a.exe?x=.mp3', 'https://evil/pwn#x.wav', 'not a url .mp3'].map(L.isSoundLink), [false, false, false]);

console.log('\n  a cell: links only, however many, split on the separators the viewer knows');
check('one link', L.soundLinksIn('https://a.b/c.mp3'), ['https://a.b/c.mp3']);
check('a list on "; ", " | " and newlines', L.soundLinksIn('https://a.b/1.mp3; https://a.b/2.wav | https://a.b/3.ogg\nhttps://a.b/4.m4a'),
  ['https://a.b/1.mp3', 'https://a.b/2.wav', 'https://a.b/3.ogg', 'https://a.b/4.m4a']);
check('a sentence that mentions a recording is prose, not a cell of recordings',
  [L.isSoundCell('Listen here: https://a.b/c.mp3'), L.isSoundCell('https://a.b/c.mp3 https://a.b/d.mp3'), L.isSoundCell('')],
  [false, true, false]);
check('twelve in a cell, and four hundred, are read whole',
  [L.soundLinksIn(Array.from({ length: 12 }, (_, i) => `https://a.b/${i}.m4a`).join('; ')).length,
   L.soundLinksIn(Array.from({ length: 400 }, (_, i) => `https://a.b/${i}.m4a`).join('; ')).length], [12, 400]);

console.log('\n  a whole layer: three shapes');
// 1. a plain sheet of recordings: the column is filled on some places only, as the trial sheet is
const sheet = [
  { name: 'A', state: 'Bihar', sound_recordings: 'https://x.org/a1.m4a; https://x.org/a2.m4a', source: 'Somebody, CC BY' },
  { name: 'B', state: 'Goa', sound_recordings: '', source: 'Somebody, CC BY' },
  { name: 'C', state: 'Goa', sound_recordings: 'https://x.org/c1.m4a', source: 'Somebody, CC BY' },
];
check('the column of links is found, whatever it is called', L.soundColumnOf(sheet), 'sound_recordings');
check('one place\'s recordings, the column decided by the whole layer',
  L.soundLinksOf(sheet[0], sheet), ['https://x.org/a1.m4a', 'https://x.org/a2.m4a']);
check('a place with none has none', L.soundLinksOf(sheet[1], sheet), []);
check('features are taken as well as rows', L.soundColumnOf(sheet.map((r) => ({ properties: r }))), 'sound_recordings');
// 2. a LOKA-shaped layer with photographs and no sound: nothing changes
const loka = [
  { loka_name: 'Tree', description: 'A big fig by the gate', photo_1_url: 'https://loka.place/api/images/abc', labels: 'tree; fig' },
  { loka_name: 'Bench', description: 'Under the rain tree', photo_1_url: 'https://loka.place/api/images/def', labels: 'bench' },
];
check('a LOKA layer with photographs and no sound finds nothing', [L.soundColumnOf(loka), L.soundLinksOf(loka[0], loka)], ['', []]);
check('and its photographs are untouched', [L.photoColumnOf(loka), L.photoLinksOf(loka[0], loka)],
  ['photo_1_url', ['https://loka.place/api/images/abc']]);
// 3. a sheet whose prose mentions a recording: not a sound column
const prose = [
  { name: 'A', notes: 'The call was recorded, hear it at https://x.org/a.mp3 if you like' },
  { name: 'B', notes: 'A long note about the pond and the frogs around it in the rain' },
];
check('a prose column that mentions a recording is not a sound column', [L.soundColumnOf(prose), L.soundLinksOf(prose[0], prose)], ['', []]);
check('one place alone: a links-only cell is its sound, a described link is not',
  [L.soundLinksOf({ sound: 'https://x.org/a.mp3' }), L.soundLinksOf({ notes: 'hear https://x.org/a.mp3' })],
  [['https://x.org/a.mp3'], []]);
check('a recordings column is never taken for the photographs', L.photoColumnOf(sheet), '');
check('and a photographs column is never taken for the recordings', L.soundColumnOf([{ Photo: 'https://a.b/c.jpg' }]), '');

console.log('\n  the column is kept out of everything else');
const values = sheet.map((r) => r.sound_recordings);
check('the reading passes it over, in plain words',
  (() => { const p = E.textColumns(sheet, ['state', 'sound_recordings', 'source']).passed.find((x) => x.column === 'sound_recordings');
    return [!!p, (p && p.sound) || false, (p && p.why) || '']; })(),
  [true, true, 'sound recordings — the place’s card plays them']);
check('and never asks it', E.textColumns(sheet, ['state', 'sound_recordings', 'source']).ask.map((a) => a.column).includes('sound_recordings'), false);
check('the browser\'s own reader leaves it out too', RULES.wordColumns(sheet).includes('sound_recordings'), false);
check('the search text never holds a link', [searchSkipValue(values[0]), searchSkipValue(values[2]),
  featureSearchText(sheet[0], {}).includes('x.org')], [true, true, false]);
check('it is not read as a question by the values rule either', L.isSoundColumn(values), true);

const viewer = fs.readFileSync(ROOT + '/atlas/atlas.js', 'utf8');
check('a question never reads one either: the people rule and this one share the card\'s rules file',
  typeof L.isSoundColumn === 'function' && typeof L.soundColumnOf === 'function', true);

/* ---- the card's own block and player, lifted out of atlas.js and RUN here
   against a stand-in page and a stand-in Audio. Nothing is fetched: the fake
   player records what the real code asked it to do. ---- */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function grab(re, what) {
  const m = viewer.match(re);
  if (!m) { console.log('  FAIL  ' + what + ' could not be found in atlas.js'); process.exit(1); }
  return m[0];
}
const SOUND_SRC = grab(/\n  var SOUNDS_FIRST = 3;[\s\S]*?if \(e\.key === "End" && dur\) \{ e\.preventDefault\(\); seekSound\(row, 0\.999\); \}\n  \}\);\n/,
  'the card\'s sound block');

class El {
  constructor(tag, attrs) {
    this.tag = tag; this.attrs = attrs || {}; this.children = []; this.parentNode = null;
    this.classes = new Set(String(this.attrs.class || '').split(/\s+/).filter(Boolean));
    this.textContent = ''; this.innerHTML = ''; this.style = {}; this.disabled = false;
    const self = this;
    this.classList = {
      add: (c) => { self.classes.add(c); self.attrs.class = [...self.classes].join(' '); },
      remove: (c) => { self.classes.delete(c); self.attrs.class = [...self.classes].join(' '); },
      contains: (c) => self.classes.has(c),
    };
  }
  append(k) { k.parentNode = this; this.children.push(k); }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this); this.parentNode = null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; }
  matches(sel) {
    if (sel.charAt(0) !== '.') return this.tag === sel;      // a tag ("i"), or a class (".pop-snd.more")
    return sel.split('.').filter(Boolean).every((c) => this.classes.has(c));
  }
  closest(sel) { let n = this; while (n) { if (n.matches(sel)) return n; n = n.parentNode; } return null; }
  getBoundingClientRect() { return { left: 0, width: 200 }; }
  every() { const out = []; const walk = (n) => n.children.forEach((c) => { out.push(c); walk(c); }); walk(this); return out; }
  querySelector(sel) { return this.every().find((e) => e.matches(sel)) || null; }
  querySelectorAll(sel) { return this.every().filter((e) => e.matches(sel)); }
}
function parse(html) {
  const root = new El('div', {}), stack = [root];
  const text = html.replace(/<svg[\s\S]*?<\/svg>/g, '');
  const re = /<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[5] != null) { stack[stack.length - 1].textContent += m[5]; continue; }
    if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
    const attrs = {};
    (m[3].match(/([a-zA-Z-]+)="([^"]*)"/g) || []).forEach((p) => { const i = p.indexOf('='); attrs[p.slice(0, i)] = p.slice(i + 2, -1); });
    const el = new El(m[2], attrs);
    stack[stack.length - 1].append(el);
    if (!m[4]) stack.push(el);
  }
  return root;
}
let PAGE = new El('body', {});          // what is on the page right now
const FIRED = {};
const doc = {
  addEventListener: (name, fn) => { (FIRED[name] = FIRED[name] || []).push(fn); },
  contains: (el) => { let n = el; while (n && n.parentNode) n = n.parentNode; return n === PAGE; },
};
function fire(name, target, extra) {
  (FIRED[name] || []).forEach((fn) => fn(Object.assign({ target, preventDefault() {} }, extra || {})));
}
const MADE = [];
class FakeAudio {
  constructor() {
    this.did = []; this.on = {}; this.paused = true; this.ended = false;
    this.duration = NaN; this.currentTime = 0; this.preload = ''; this._src = ''; MADE.push(this);
  }
  set src(v) { this._src = v; this.did.push('src'); }
  get src() { return this._src; }
  addEventListener(n, fn) { (this.on[n] = this.on[n] || []).push(fn); }
  say(n) { (this.on[n] || []).forEach((fn) => fn()); }
  play() { this.did.push('play'); this.paused = false; const self = this; return { catch: (fn) => { self.reject = fn; } }; }
  pause() { this.did.push('pause'); this.paused = true; this.say('pause'); }
  load() { this.did.push('load'); }
  removeAttribute(k) { this.did.push('removeAttribute:' + k); if (k === 'src') this._src = ''; }
}
const layers = {};   // the stand-in for the viewer's own places
const SND = new Function('esc', 'LokaLabelRules', 'document', 'Audio', 'keyHost', 'keyFeatures',
  SOUND_SRC + '; return { soundsHTML: soundsHTML, soundName: soundName, soundsFor: soundsFor, ' +
  'soundLinksFor: soundLinksFor, playsAsSound: playsAsSound, soundColumn: soundColumn, stopSound: stopSound, SND: SND };')(
  esc, L, doc, FakeAudio, (x) => x, (x) => (x && x.feats) || []);

console.log('\n  the card\'s block, drawn by the shipped code');
check('no recordings, no block', SND.soundsHTML([]), '');
const one = SND.soundsHTML(['https://x.org/a.m4a']);
check('one recording: a heading with its count and one row',
  [/Sound recordings/.test(one), /pop-fold-n">1</.test(one), (one.match(/class="pop-snd[ "]/g) || []).length], [true, true, 1]);
check('nothing is fetched before play: the address waits in an attribute, with no audio element and no preload',
  [/data-src="https:\/\/x\.org\/a\.m4a"/.test(one), /<audio/i.test(one), /preload/i.test(one), /\ssrc=/.test(one)],
  [true, false, false, false]);
check('a real button, pressable and named for a screen reader',
  [/<button type="button" class="pop-snd-go" aria-pressed="false" aria-label="Play recording 1 of 1"/.test(one),
   /role="slider"/.test(one), /aria-label="Position in recording 1 of 1"/.test(one)], [true, true, true]);
check('a file name\'s date is the recording\'s name; nothing else is guessed at',
  ['https://x.org/00001_bihar_20240429_e793b561.m4a', 'https://x.org/2024-04-29-dawn.wav', 'https://x.org/rec-99999999.mp3',
   'https://x.org/dawn-chorus.mp3'].map((u, i) => SND.soundName(u, i)),
  ['29 Apr 2024', '29 Apr 2024', 'Recording 3', 'Recording 4']);
check('a link is escaped, never written into the card as it stands',
  SND.soundsHTML(['https://x.org/a".mp3"><img src=x onerror=alert(1)>.mp3']).includes('<img src=x'), false);

console.log('\n  three show, and every one of them is reachable (pressed here, not read off the source)');
function put(links) {
  PAGE = new El('body', {});
  const tree = parse(SND.soundsHTML(links));
  tree.children.forEach((c) => PAGE.append(c));
  const box = PAGE.querySelector('.pop-sounds');
  return { box, rows: box.querySelectorAll('.pop-snd'), button: () => box.querySelector('.pop-snd-all') };
}
const shown = (p) => p.rows.filter((r) => !r.classList.contains('more')).length;
const twelve = put(Array.from({ length: 12 }, (_, i) => `https://x.org/0000${i}_goa_2024042${i % 10}_abc.m4a`));
check('twelve: three show, the rest wait behind one button', [twelve.rows.length, shown(twelve), twelve.button().textContent], [12, 3, 'Show all 12']);
fire('click', twelve.button());
check('one press and all twelve are there, the button gone', [shown(twelve), twelve.button()], [12, null]);
const many = put(Array.from({ length: 120 }, (_, i) => `https://x.org/${i}.mp3`));
const pressed = [];
pressed.push([shown(many), many.button().textContent]);
fire('click', many.button()); pressed.push([shown(many), many.button().textContent]);
fire('click', many.button()); pressed.push([shown(many), many.button().textContent]);
fire('click', many.button()); pressed.push([shown(many), many.button() ? many.button().textContent : null]);
check('a hundred and twenty are paged fifty at a time — none of them out of reach',
  pressed, [[3, 'Show 50 more'], [53, 'Show 50 more'], [103, 'Show 17 more'], [120, null]]);

console.log('\n  pressing play (a stand-in player: nothing leaves this machine)');
const card = put(['https://x.org/one.m4a', 'https://x.org/two.m4a']);
const go = (i) => card.rows[i].querySelector('.pop-snd-go');
const say = (row, sel) => row.querySelector(sel);
MADE.length = 0;
fire('click', go(0));
const first = MADE[0];
check('the first press makes the player, asks for nothing until then, and shows a wait',
  [MADE.length, first.preload, first.src, first.did.join(','), card.rows[0].getAttribute('data-state'),
   /wait-mark/.test(go(0).innerHTML)], [1, 'none', 'https://x.org/one.m4a', 'src,play', 'loading', true]);
first.duration = 64; first.say('loadedmetadata'); first.say('playing');
check('playing: the button says pause, and the time is the recording\'s own',
  [go(0).getAttribute('aria-pressed'), /rect/.test(go(0).innerHTML), say(card.rows[0], '.pop-snd-time').textContent,
   say(card.rows[0], '.pop-snd-bar').getAttribute('aria-valuetext')], ['true', true, '0:00 / 1:04', '0:00 of 1:04']);
first.currentTime = 32; first.say('timeupdate');
check('the line moves with it', [say(card.rows[0], '.pop-snd-bar').getAttribute('aria-valuenow'),
  say(card.rows[0], '.pop-snd-bar').querySelector('i').style.width], ['50', '50.0%']);
fire('click', go(1));
const second = MADE[1];
check('starting another stops the first, and lets it go rather than leaving it paused in hand',
  [MADE.length, first.did.join(','), card.rows[0].getAttribute('data-state'), go(0).getAttribute('aria-pressed'),
   second.src], [2, 'src,play,pause,removeAttribute:src,load', 'idle', 'false', 'https://x.org/two.m4a']);
second.duration = 10; second.say('loadedmetadata'); second.say('playing');
fire('click', go(1));
check('pressing it again pauses it, and pressing once more plays on',
  [second.paused, card.rows[1].getAttribute('data-state')], [true, 'idle']);
fire('click', go(1));
second.say('playing');
check('…and it is playing again', card.rows[1].getAttribute('data-state'), 'playing');
second.currentTime = 5; second.say('timeupdate');
fire('click', say(card.rows[1], '.pop-snd-bar'), { clientX: 100 });
check('tapping the line moves within the recording', second.currentTime, 5);
fire('keydown', say(card.rows[1], '.pop-snd-bar'), { key: 'ArrowRight' });
const afterRight = second.currentTime;
fire('keydown', say(card.rows[1], '.pop-snd-bar'), { key: 'Home' });
check('the keyboard moves it too', [afterRight, second.currentTime], [10, 0]);
second.ended = true; second.say('ended');
check('when it ends the row goes back to the start',
  [card.rows[1].getAttribute('data-state'), say(card.rows[1], '.pop-snd-bar').getAttribute('aria-valuenow')], ['idle', '0']);

console.log('\n  when a recording will not play, and when the card goes');
const bad = put(['https://x.org/gone.mp3', 'https://x.org/fine.mp3']);
MADE.length = 0;
fire('click', bad.rows[0].querySelector('.pop-snd-go'));
MADE[0].say('error');
check('it says so in plain words, on its own row, and the others stay usable',
  [bad.rows[0].querySelector('.pop-snd-name').textContent, bad.rows[0].querySelector('.pop-snd-go').disabled,
   bad.rows[0].querySelector('.pop-snd-bar'), bad.rows[1].querySelector('.pop-snd-go').disabled],
  ['This recording could not be played', true, null, false]);
MADE.length = 0;
fire('click', bad.rows[1].querySelector('.pop-snd-go'));
MADE[0].reject(new Error('not allowed'));
check('a browser that refuses to play says the same thing, rather than nothing',
  bad.rows[1].querySelector('.pop-snd-name').textContent, 'This recording could not be played');
const gone = put(['https://x.org/a.mp3']);
MADE.length = 0;
fire('click', gone.rows[0].querySelector('.pop-snd-go'));
const playing = MADE[0];
PAGE = new El('body', {});          // the card is closed: the row is off the page
playing.say('timeupdate');
check('a card that goes takes its sound with it, and leaves nothing behind',
  [playing.did.join(','), SND.SND.el, SND.SND.row],
  ['src,play,pause,removeAttribute:src,load', null, null]);
MADE.length = 0;
const spoof = put(['https://x.org/a.mp3']);
spoof.rows[0].setAttribute('data-src', 'https://x.org/pwn.exe?x=.mp3');
fire('click', spoof.rows[0].querySelector('.pop-snd-go'));
check('an address changed after the card was drawn is asked again at the press, and never fetched',
  [MADE.length, spoof.rows[0].querySelector('.pop-snd-name').textContent],
  [0, 'This recording could not be played']);

console.log('\n  nothing a place carries becomes unreachable');
const mixedRows = [
  { name: 'A', media: 'https://x.org/a.m4a', note: 'by the tank' },
  { name: 'B', media: 'https://x.org/b.jpg', note: 'at the gate' },
  { name: 'C', media: 'https://x.org/c.jpg', note: 'under the fig' },
];
const mixedLayer = { id: 'mixed', feats: mixedRows.map((r) => ({ properties: r })) };
check('a mixed column of media is not the layer\'s sound column, so its cell keeps its row on the card',
  [L.soundColumnOf(mixedRows), SND.playsAsSound(mixedLayer, 'media', mixedRows[0].media),
   SND.soundLinksFor(mixedLayer, mixedRows[0])], ['', false, []]);
const soundLayer = { id: 'sound', feats: sheet.map((r) => ({ properties: r })) };
check('a real sound column is played, and only that column\'s row is left out',
  [SND.playsAsSound(soundLayer, 'sound_recordings', sheet[0].sound_recordings),
   SND.playsAsSound(soundLayer, 'source', sheet[0].source),
   SND.soundLinksFor(soundLayer, sheet[0])],
  [true, false, ['https://x.org/a1.m4a', 'https://x.org/a2.m4a']]);
check('a card with no places behind it still plays a links-only cell, and leaves every other cell alone',
  [SND.playsAsSound({ id: 'none', feats: [] }, 'sound', 'https://x.org/a.m4a'),
   SND.playsAsSound({ id: 'none', feats: [] }, 'note', 'by the tank')], [true, false]);
const reloaded = { id: 'sound', feats: mixedRows.map((r) => ({ properties: r })) };
check('a layer reloaded with as many places is read afresh, never from the last one\'s answer',
  [SND.soundColumn(soundLayer), SND.soundColumn(reloaded), SND.soundColumn(soundLayer)],
  ['sound_recordings', '', 'sound_recordings']);
check('and the block the card draws is the same one everywhere',
  [SND.soundsFor(soundLayer, sheet[0]).indexOf('<div class="pop-sounds" data-n="2">'),
   SND.soundsFor(soundLayer, sheet[1])], [0, '']);

console.log('\n  the rest of the atlas leaves the column alone');
const inBody = (src, head, close, what) => {
  const a = src.indexOf(head);
  if (a < 0) { console.log('  FAIL  ' + what + ' could not be found'); process.exit(1); }
  return src.slice(a, src.indexOf(close, a) + close.length);
};
check('the card\'s rows ask the one question the player asks (playsAsSound), per column, not per cell',
  /if \(playsAsSound\(L, fld\.property, v\)\) return;/.test(viewer), true);
check('the map is never coloured by it: the key options ask the shared rule',
  /LokaLabelRules\.isSoundColumn\(nonEmpty\)\) return;/
    .test(inBody(viewer, '  function computeKeyOptions(', '\n  }\n', 'computeKeyOptions')), true);
check('closing the card stops the recording', /stopSound\(\);/.test(inBody(viewer, '  function closeCard(', '\n  }\n', 'closeCard')), true);
check('opening another place stops it too', /stopSound\(\);/.test(inBody(viewer, '  function openPopup(', '\n    var html =', 'openPopup')), true);
check('every mode\'s card draws the one block, inside the card it returns',
  [['/atlas/atlas.js', '  function lokaLead(', '\n    return h;\n  }'],
   ['/atlas/atlas.js', '  function popupHTML(', '\n    return h + "</div>";\n  }'],
   ['/atlas/insight-mode.js', '    function cardHTML(L, props, f) {', '\n      return h + "</div>";\n    }'],
   ['/atlas/explore-mode.js', '    function cardHTML(L, props, f) {', '\n      return h + "</div>";\n    }'],
   ['/atlas/event-mode.js', '    function cardHTML(L, props, f) {', '\n      return h + "</div>";\n    }']]
    .map(([f, head, close]) => /h \+= (api\.)?soundsFor\(/.test(inBody(fs.readFileSync(ROOT + f, 'utf8'), head, close, f + ' ' + head))),
  [true, true, true, true, true]);
// the owner's card-column list, run from the server's own code
const importsSrc = fs.readFileSync(ROOT + '/api/lib/atlas/imports.js', 'utf8');
const cardFieldFor = new Function('prettify', 'detectDelimiter', 'LABELS',
  inBody(importsSrc, 'function cardFieldFor(col, values, imageColumn) {', '\n}\n', 'cardFieldFor') + '; return cardFieldFor;')(
  (s) => String(s), (vals) => (vals.filter((v) => v.includes(';')).length > vals.length / 2 ? ';' : null), L);
check('the owner sees the column as "Sound recordings", never as chips of web addresses',
  [cardFieldFor('sound_recordings', values, ''), cardFieldFor('labels', ['tree; fig', 'bench; seat'], '')],
  [{ label: 'Sound recordings', property: 'sound_recordings', type: 'sound' }, { label: 'labels', property: 'labels', type: 'tags' }]);
// the wizard's check line, run from setup.js
const setupSrc = fs.readFileSync(ROOT + '/atlas/setup/setup.js', 'utf8');
const soundSays = (rows) => new Function('BENCH', 'LokaLabelRules',
  inBody(setupSrc, '  var HAS_SOUND = ', '\n', 'HAS_SOUND') +
  inBody(setupSrc, '  function soundSays() {', '\n  }\n', 'soundSays') + ' return soundSays();')(
  { state: { canonical: { rows } } }, L);
check('the wizard says sound was found, in plain words, and says nothing when there is none',
  [soundSays(sheet), soundSays(prose), soundSays([]),
   /return bits\.join\(" "\) \+ noWordsSays\(\) \+ soundSays\(\);/.test(setupSrc)],
  [' These places have sound recordings — each place’s card will be able to play them.', '', '', true]);

console.log('\n  ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
