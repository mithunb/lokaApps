/* Run me with: node test/run.mjs — or on my own with node.
 *
 * The viewer UX batch (late September 2026): the place card docks at the
 * right on a wide screen; a pressed kind in a key says so where it was
 * pressed; counted discs are ink, not Leaf; discs and pins that would land
 * on each other are drawn once; a pin layer's names are drawn by the map;
 * and five wordings a visitor met were put into plain words. Measured in a
 * browser on LOKA x Bengaluru, Cubbon Park and the Multispecies atlas at
 * 1280, 900 and 375 wide before being written down here. These checks lift
 * the pure functions out of atlas.js and read the rest of the source
 * statically. No network, no browser.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let pass = 0, fail = 0;
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log('  ' + (ok ? 'PASS' : 'FAIL') + '  ' + label +
    (ok ? '' : '\n        got  ' + JSON.stringify(got) + '\n        want ' + JSON.stringify(want)));
}
// lift top-level-of-the-IIFE functions out of atlas.js by name; the last
// named one is returned, and may call the ones lifted before it
function lift(src, names) {
  let body = '';
  for (const name of names) {
    const i = src.indexOf('\n  function ' + name + '(');
    if (i < 0) throw new Error('no function ' + name);
    const j = src.indexOf('\n  }\n', i);
    body += src.slice(i, j + 4) + '\n';
  }
  return new Function(body + 'return ' + names[names.length - 1] + ';')();
}
// WCAG contrast of two hex colours
function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }

const js = fs.readFileSync(ROOT + '/atlas/atlas.js', 'utf8');
const html = fs.readFileSync(ROOT + '/atlas/index.html', 'utf8');
const design = fs.readFileSync(ROOT + '/DESIGN.md', 'utf8');

console.log('\n  1. a place opens IN the panel, at every width (29 Dec 2026)');
const desk = html.slice(html.indexOf('a place opens IN the panel (wide screen)'), html.indexOf('/* ---- the map button'));
check('inside the wide-screen block, the card takes the panel over and the list steps aside',
  /\.atlas-panel\.card-mode \.panel-head,\s*\.atlas-panel\.card-mode > \.ctl-search,\s*\.atlas-panel\.card-mode > \.ev-chips,\s*\.atlas-panel\.card-mode > \.ev-subchips,\s*\.atlas-panel\.card-mode \.sheet-body \{ display:none; \}/.test(desk) &&
  /\.atlas-panel\.card-mode \.sheet-card \{ display:flex; flex-direction:column; flex:1 1 auto; min-height:0; \}/.test(desk), true);
check('the card scrolls inside the panel, and its own box has no second frame',
  /\.atlas-panel\.card-mode \.sheet-card-body \{ flex:1 1 auto; min-height:0; overflow-y:auto;/.test(desk) &&
  /\.atlas-panel\.card-mode \.sheet-card-body \.pop \{ padding:0; max-height:none; overflow:visible;/.test(desk), true);
check('nothing docks at the map\'s right any more: no card-docked rule is left',
  /card-docked/.test(html), false);
check('and atlas.js has let the docked card go with it',
  /cardDocked|keepClearOfCard|card-top/.test(js), false);
check('openPopup routes every card into the panel, same HTML, chooser and all',
  /var cpop = openCardInSheet\(L, feature, lngLat, html, offsetPx\);\s*if \(cpop\) \{\s*if \(rows && rows\.length > 1\) wireChooser\(cpop, L, rows\);\s*announceCard\(L, feature, cpop\);\s*return cpop;\s*\}/.test(js), true);
check('the phone card keeps its bottom rule with the same !important, as before',
  /\.atlas-stage \.atlas-popup\.maplibregl-popup \{\s*\n\s*position:absolute; inset:auto 8px calc\(var\(--sheet-h, 0px\) \+ 8px\) 8px;/.test(html) &&
  /width:auto; max-width:none !important; transform:none !important;/.test(html), true);
check('the pin is panned out from under the panel and the key strip',
  /function keepPlaceBesidePanel\(lngLat, offsetPx\) \{[\s\S]*?map\.panBy\(\[dx, dy\], \{ duration: 250 \}\);/.test(js), true);
check('framing no longer keeps room at the right for a card that is not there',
  /pad\.right = Math\.min\(mr\.width \* 0\.45, 340/.test(js), false);
check('the way back says what it goes back to — the modes\' questions list included',
  /if \(controls\.querySelector\("\.in-q, \.in-wrap"\)\) return "Back to the questions";/.test(js) &&
  /if \(controls\.querySelector\("\.key-entry"\)\) return "Back to the questions";/.test(js) &&
  /if \(controls\.querySelector\("\.ctl-row"\)\) return "Back to the layers";/.test(js) &&
  /return "Back to the list";/.test(js), true);
check('…and a phone\'s sheet is left with whatever words its mode gave it ("This map", "Back to the panel")',
  // (that it is LEFT so is run for real in the follow-ups block below; here, that the mode still sets them)
  /back\.lastChild\.nodeValue = "This map"/.test(fs.readFileSync(ROOT + '/atlas/insight-mode.js', 'utf8')), true);
check('Back puts the list back untouched: nothing is rebuilt, only hidden, so the scroll, the open question and the search text are as they were',
  /if \(controls\) controls\.scrollTop = prev\.scroll;/.test(js) &&
  /\.atlas-panel\.card-mode > \.ctl-search,[\s\S]{0,120}\.atlas-panel\.card-mode \.sheet-body \{ display:none; \}/.test(html), true);
check('a click on EMPTY map puts a wide screen\'s card away (and cannot close the one it just opened)',
  /if \(CARD\.open && !onKeyStrip\(e\) && !clusterAt\(e\.point\) && !\(pickAt && pickAt\(e\.point\)\)\) closeCard\(true\);/.test(js) &&
  /^  var pickAt = null;$/m.test(js) && /pickAt = pick;/.test(js), true);
check('Esc still goes back to the panel, not to a removed popup',
  /if \(LAST_POP\._card\) \{ e\.preventDefault\(\); e\.stopImmediatePropagation\(\); closeCard\(true\); return; \}/.test(js), true);

console.log('\n  1b. the key is on the map (wide screens)');
check('one key element in the markup, hidden until there is something to decode',
  (html.match(/id="atlas-mapkey"/g) || []).length, 1);
check('…and a screen reader is not read it twice: the panel already holds every word',
  /<div class="atlas-mapkey" id="atlas-mapkey" aria-hidden="true" hidden><\/div>/.test(html), true);
check('ONE key, not two: the strip is copied from the panel\'s own open rows',
  /\[\]\.slice\.call\(document\.querySelectorAll\("#atlas-controls \.key-entry\.open"\)\)/.test(js) &&
  /marks: row\.querySelectorAll\("\.key-body \.key-answer"\)/.test(js), true);
check('hidden when nothing colours the map, and on a phone',
  /if \(onPhone\(\) \|\| !keys\.length\) \{ box\.hidden = true; return; \}/.test(js) &&
  /\.filter\(function \(k\) \{ return k\.marks\.length > 0; \}\);/.test(js), true);
check('shown when a question is on, with its heading and each answer\'s own mark',
  /box\.appendChild\(el\("span", "mapkey-q", esc\(k\.head \? k\.head\.textContent : ""\)\)\);/.test(js) &&
  /var sw = k\.marks\[i\]\.querySelector\("\.leg-sat, \.leg-swatch, \.leg-icon, \.leg-dot, \.leg-sw, svg"\);/.test(js) &&
  /box\.hidden = false;/.test(js), true);
check('it follows the panel: rebuilt rows, a rebuilt panel and the 720px flip all tell it',
  (js.match(/queueMapKey\(\);/g) || []).length >= 3, true);
check('drawn on a wide screen only, beside the panel, and never over the map button',
  /\.atlas-mapkey \{ display:none; \}/.test(html) &&
  /\.atlas-mapkey \{ position:absolute; z-index:4; top:8px; left:calc\(var\(--panel-w, 400px\) \+ 1\.5rem\);/.test(html) &&
  /\.atlas-mapkey\[hidden\] \{ display:none; \}/.test(html), true);
check('and it is a label, not a target: clicks go to the map underneath',
  /\.atlas-mapkey \{[^}]*pointer-events:none;/.test(html), true);
/* The modes draw their own key on the map (insight-mode.js .in-chips) and
   their panel has no .key-entry rows; #atlas-mapkey serves the standard
   view, which does. One key on the map either way. */
check('two layers both coloured show two keys, with a hairline between',
  /if \(n\) box\.appendChild\(el\("span", "mapkey-sep"\)\);/.test(js) &&
  /\.mapkey-sep \{ width:1px; align-self:stretch;/.test(html), true);
check('…and it stands down wherever a mode is already drawing one',
  /if \(document\.querySelector\("\.atlas-stage > \.in-chips"\)\) \{ box\.hidden = true; return; \}/.test(js), true);

console.log('\n  1d. the modes share the panel, so they share its card');
const ex = fs.readFileSync(ROOT + '/atlas/explore-mode.js', 'utf8');
const ev = fs.readFileSync(ROOT + '/atlas/event-mode.js', 'utf8');
check('"What\'s around here" and Event search close the card before rebuilding the list it hides, at every width',
  /api\.closeCard\(\);\s*if \(api\.onPhone\(\)\) api\.setSheet\("peek"\);\s*if \(api\.centreOn\)/.test(ex) &&
  /if \(state\.search\) \{ api\.closeCard\(\); if \(api\.onPhone\(\)\) api\.setSheet\("full"\); \}/.test(ev) &&
  /api\.closeCard\(\);\s*if \(api\.onPhone\(\)\) api\.setSheet\("peek"\);\s*renderList\(\);/.test(ev), true);
check('their chip rows step aside under a card instead of hanging over it',
  /\.atlas-panel\.card-mode > \.ev-chips,\s*\.atlas-panel\.card-mode > \.ev-subchips,/.test(html), true);
check('a tap on the card\'s body is the phone sheet\'s gesture only',
  /if \(!onPhone\(\)\) return;\s*if \(!CARD\.open \|\| CARD\.h !== "peek"\) return;/.test(js), true);
check('opening one place after another from the search box does not pull the keyboard out of it',
  /if \(back && !typing && \(firstOpen \|\| adrift\)\)/.test(js) && /var adrift = !at \|\| at === document\.body;/.test(js) &&
  /typing = !!at && \(at\.tagName === "INPUT" \|\| at\.tagName === "TEXTAREA" \|\| at\.isContentEditable\);/.test(js), true);
check('a card in a folded panel has a height cap, so it scrolls instead of running off the map',
  /\.atlas-panel\.collapsed\.card-mode \{ width:clamp\(19\.5rem, 36%, 400px\); bottom:8px; \}/.test(html), true);

console.log('\n  1c. the panel on a wide screen: floating, and larger type');
check('it floats with a margin all round, the page\'s corner and a lifted shadow',
  /\.atlas-full \.atlas-stage \{ --panel-gap:10px; \}/.test(html) &&
  /\.atlas-full \.atlas-panel \{ top:var\(--panel-gap, 10px\); bottom:var\(--panel-gap, 10px\); left:var\(--panel-gap, 10px\);\s*border:1px solid var\(--color-border\); border-radius:var\(--radius-lg\); box-shadow:var\(--shadow-lg\); \}/.test(html), true);
check('the toolbar, the key and the credit line all measure from the panel plus that gap',
  (html.match(/left:calc\(var\(--panel-w, 400px\) \+ var\(--panel-gap, 10px\) \* 2 \+ 4px\)/g) || []).length, 3);
check('the question on the map is the panel\'s headline, in the title\'s face',
  /\.atlas-panel \{ --t-key-head:1\.35rem; --t-key-row:1rem; --t-key-help:\.875rem; \}/.test(html) &&
  /\.atlas-panel \.key-entry\.open > \.key-toggle \.key-head \{\s*font-family:var\(--font-display\); font-size:var\(--t-key-head\);/.test(html), true);
check('its answers read at body size, and the small print at 14px',
  /\.atlas-panel \.key-body button\.key-answer \{ font-size:var\(--t-key-row\); min-height:34px; \}/.test(html) &&
  /\.atlas-panel \.key-fold, \.atlas-panel \.key-only, \.atlas-panel \.key-note,[\s\S]{0,120}\{ font-size:var\(--t-key-help\); \}/.test(html), true);
check('the ⓘ beside an answer is a 28px target',
  /\.atlas-panel \.lbl-info \{ width:28px; height:28px;/.test(html), true);
check('all of it on a wide screen only: the phone\'s sizes and sheet are untouched',
  html.indexOf('--t-key-head:1.35rem') > html.indexOf('@media (min-width:721px){') &&
  html.indexOf('--t-key-head:1.35rem') < html.indexOf('@media (max-width:720px){'), true);
check('Esc puts the card away (on a phone, back to the layers)', /if \(e\.key !== "Escape" \|\| !LAST_POP \|\| e\.defaultPrevented\) return;[\s\S]*?try \{ LAST_POP\.remove\(\); \} catch \(err\) \{\}/.test(js), true);
check('a tapped marker is the chosen one; an area\'s marker rings its outline with it', /function spiderClick\(L, entry\) \{[\s\S]*?selectRow\(L, entry\.f\._row, entry\.shape \? shapeRef\(L, entry\.shape, entry\.f\._row\) : null\);/.test(js), true);
check('the chosen pin wears the Sindoor ring', /\.atlas-mnode\.sel \.atlas-pin\.loc::before \{[^}]*border:2px solid var\(--color-sindoor\);/.test(html) && /function markSelPin\(\) \{/.test(js), true);

console.log('\n  2. a pressed kind says so where it was pressed');
check('the pressed chip wears a small × (tap again to clear)', (js.includes('var x = el("span", "key-x", "\\u00d7");') || js.includes('var x = el("span", "key-x", "×");')) && /button\.key-kind\.on \.key-x \{ display:inline-flex; \}/.test(html), true);
check('the other kinds of that key step back but stay tappable', /b\.classList\.toggle\("dim", sameKey && !on\);/.test(js) && /button\.key-kind\.dim \{ opacity:\.55; \}/.test(html) && /button\.key-kind\.dim:hover \{ opacity:1; \}/.test(html), true);
check('under the key: "Showing only Culture (32) · Show all"', /t\.textContent = "Showing only " \+ what \+ \(litN \? " \(" \+ litN \+ "\)" : ""\);/.test(js) && /var all = el\("button", "key-only-all", "Show all"\);/.test(js), true);
check('the line sits after that key\'s kinds', /out\.push\(keyOnlyLine\(L, opt\)\);\s*return out;/.test(js), true);
check('Show all clears the filter the way the count line does', /all\.onclick = function \(\) \{ unpickAnswer\(\); \};/.test(js), true);
check('the line is hidden when nothing is pressed', /line\.hidden = !mine;/.test(js) && /\.key-only\[hidden\] \{ display:none; \}/.test(html), true);
// (October 2026: the hint is one line about opening a row; the second tap is
// explained by the "Showing only … · Show all" line under the pressed kind)
check('the how-to is one line in the layer\'s ⓘ, and the second tap is said under the pressed kind', /var HOW_TO = "Mark each place by one of the questions below\. Open a question to colour the map by its answers\. Tap an answer to show those places and the words people used for it; tap it again to see everything\.";/.test(js) && /Showing only " \+ what/.test(js), true);
check('(b) from dadd121 stands: a kind narrows the map; (a) the list it coloured is gone (October 2026)', !/function collMarkEl\(/.test(js) && /r\.onclick = function \(\) \{ filterByKind\(L, opt, which, it\.label\); \};/.test(js), true);

console.log('\n  3. counted discs are ink, not Leaf');
const inks = js.match(/var DISC_INK = \[("#[0-9A-F]{6}"), ("#[0-9A-F]{6}"), ("#[0-9A-F]{6}")\];/);
check('three steps of ink by count', !!inks, true);
const steps = inks ? [inks[1], inks[2], inks[3]].map((s) => s.replace(/"/g, '')) : [];
check('the palest is Ink Soft, the darkest is Ink', [steps[0], steps[2]], ['#5A5751', '#24211D']);
check('the white count clears 4.5:1 on every step (measured here)', steps.map((c) => contrast(c, '#FFFFFF') >= 4.5), [true, true, true]);
check('and the steps get darker, never lighter', steps.map(lum).every((l, i, a) => i === 0 || l < a[i - 1]), true);
check('no Leaf left on a disc or its hover footprint', /"#4F8161"|"#2A6B41", 50|fill-color": "#2A6B41"/.test(js), false);
check('the disc and its count draw from one paint and one layout', /paint: discPaint\(\)/.test(js) && /layout: countLayout\(\)/.test(js), true);
check('the zoom badge (a manifest\'s own cluster stanza) went ink with them', /\.atlas-cluster \{[^}]*border:1\.5px solid var\(--color-text-secondary\);/.test(html) && /\.cl-count \{[^}]*background:var\(--color-text-secondary\);/.test(html), true);

console.log('\n  4. discs and pins that would land on each other are drawn once');
check('the merge runs after every verdict', /\(MANIFEST\.layers \|\| \[\]\)\.forEach\(function \(L\) \{ if \(L\._foldEl\) updateFoldNote\(L\); \}\);\s*mergeOverlaps\(\);/.test(js), true);
check('it reads the source, not the drawn layer (which is missing what it hid)', /map\.querySourceFeatures\(CLUSTER_SRC, \{ filter: \["has", "point_count"\] \}\)/.test(js), true);
check('discs and pins are measured in screen pixels, with a 3px gap', /var MERGE_GAP = 3;/.test(js) && /var lim = items\[i\]\.r \+ items\[j\]\.r \+ MERGE_GAP;/.test(js), true);
check('two pins alone are the engine\'s business, not the merge\'s', /if \(items\[i\]\.pin && items\[j\]\.pin\) continue;/.test(js), true);
check('a keyed pin\'s rows count in its footprint', /r: 12 \+ rw \/ 2/.test(js), true);
check('the merged disc counts every member', /n \+= m\.n; sx \+= m\.x \* m\.n; sy \+= m\.y \* m\.n;/.test(js), true);
check('its parts are filtered out (discs) or hidden (pins)', /map\.setFilter\(CLUSTER_LAYER, keep\);/.test(js) && /m\.pin\.e\._absorbed = true;/.test(js) && /\(\(!e\._clustered && !e\._absorbed\) \|\| e\._fanned\)/.test(js), true);
check('a click zooms where a zoom would part them, and fans where it would not', /function mergedClick\(f\) \{[\s\S]*?map\.easeTo\(\{ center: m\.at, zoom: Math\.min\(z \+ 0\.25, maxZ\)[\s\S]*?spiderfyLeaves\("m" \+ f\.properties\.mid, m\.at, leaves\.slice\(0, FAN_MAX\)\);/.test(js), true);
check('a fresh index clears the merge before re-reading', /clearMerged\(true\);   \/\/ a fresh index means fresh verdicts/.test(js), true);
check('a hover names the count, as on any disc (and, coloured, what it holds — discRowsEl)', /showHint\(f\.properties\.point_count \+ " places here", \{ x: p\.x, y: p\.y - DISC_R\[discBracket\(f\.properties\.point_count\)\] \}, "cl\|m" \+ f\.properties\.mid, discRowsEl\(f\.properties\)\);/.test(js), true);
check('the merged layers are torn down with the engine', /"atlas-cluster-merged-count", MERGED_RING_LAYER, MERGED_LAYER\]\.forEach/.test(js) && /if \(map\.getSource\(MERGED_SRC\)\) map\.removeSource\(MERGED_SRC\);/.test(js), true);

console.log('\n  5. a pin layer\'s names are drawn by the map');
check('the span under the pin is gone', /node\.appendChild\(el\("span", "atlas-mlabel"/.test(js), false);
check('a pin layer with label_text gets a names source and two symbol layers', /function ensurePinNames\(L\) \{/.test(js) && /id: L\.id \+ "-pinname", type: "symbol"/.test(js) && /id: L\.id \+ "-pinbox", type: "symbol"/.test(js), true);
check('names collide and drop; alwaysShow keeps them all', /"text-allow-overlap": !!t\.alwaysShow,\s*"text-ignore-placement": !!t\.alwaysShow,\s*"text-optional": true/.test(js), true);
check('every pin claims its ground with an invisible box, so no name sits on a pin', /"icon-image": PIN_NAME_BOX, "icon-anchor": "bottom", "icon-allow-overlap": true, "icon-ignore-placement": false/.test(js), true);
check('the names go under the counted discs, whose counts now claim their ground', /var before = map\.getLayer\(CLUSTER_LAYER\) \? CLUSTER_LAYER : undefined;/.test(js) && /"text-ignore-placement": false\n/.test(js), true);
check('only pins standing alone are named — not folded, hidden, merged or fanned', /if \(e\.hidden \|\| e\._clustered \|\| e\._absorbed \|\| e\._fanned\) return;/.test(js), true);
check('the names follow every change of display', /function paintMarkerDisplay\(L\) \{[\s\S]*?syncPinNames\(L\);\s*\}/.test(js), true);
const shortName = lift(js, ['shortName']);
check('a short name is itself', shortName('Tree stump seats for weary humans', 40), 'Tree stump seats for weary humans');
check('a sentence is cut at a word with an ellipsis', shortName('Cubbon Park - Established in 1870, this vibrant city park', 28), 'Cubbon Park - Established…');
check('a word too long to cut at is cut anyway', shortName('Supercalifragilisticexpialidocious-and-then-some', 20), 'Supercalifragilisti…');
check('the cut is set by the manifest (maxChars), 32 unless told — unless a mode asks for whole names (Insight, 7 Nov 2026)', /var max = EV && EV\.fullNames \? FULL_NAME_MAX : \(t\.maxChars \|\| 32\);/.test(js) && /var FULL_NAME_MAX = 90;/.test(js), true);

console.log('\n  6. plain words');
const uploadKind = lift(js, ['uploadKind']);
check('(i) a spreadsheet is "a spreadsheet", never its filename', uploadKind('Multispecies Landscape Assessment Timeline 2026.xlsx'), 'a spreadsheet');
check('a GeoJSON is "a map file"', uploadKind('wards.geojson'), 'a map file');
check('nothing recorded says nothing', uploadKind(''), '');
check('the info note reads "Added by Socratus, from a spreadsheet"', /var by = "Added by " \+ \(L\.addedBy\.org \|\| L\.addedBy\.name\) \+ \(kind \? ", from " \+ kind : ""\);/.test(js), true);
check('and with nobody named, "From a spreadsheet someone shared"', /var from = "From " \+ kind \+ " someone shared";/.test(js), true);
check('the filename never reaches the note', /"From " \+ L\.uploadedAs/.test(js), false);
/* prettyCol is the shared rule now (atlas/label-rules.js, October 2026), so
   the lifted copy needs that rule in scope, as the page has it. */
globalThis.LokaLabelRules = (await import('node:module')).createRequire(import.meta.url)(ROOT + '/atlas/label-rules.js');
const dateKeyName = lift(js, ['prettyCol', 'dateKeyName']);
check('(ii) created_at is "When it was added"', dateKeyName('created_at'), 'When it was added');
check('updated_at is "When it was last changed"', dateKeyName('updated_at'), 'When it was last changed');
check('any other date keeps its own name', dateKeyName('date_of_visit'), 'Date of visit');
check('the grouping is said in brackets: "(by month)"', /if \(grain\) shown \+= " \(by " \+ grain \+ "\)";/.test(js), true);
// (October 2026: the share moved inside the row's open body, as a sentence)
check('(iii) the share under an open question says whose answers they are: "Answers come from 88% of the tags"', /var reach = el\("div", "key-reach", "Answers come from " \+ pct \+ "% of the " \+ nounK\);/.test(js), true);
check('with the long form one hover away, in the layer\'s own word', /reach\.title = "Answers to this question come from " \+ pct \+ " of every 100 " \+ nounK;/.test(js), true);
check('no "no answer" row in a key', /label: "no answer"/.test(js), false);
check('and no "left blank" line on a card', /if \(!vals\.length\) return;/.test(js), true);
check('(iv) a one-colour layer\'s legend row that only repeats its name is dropped', /if \(collectionLayer\(L\) \|\| \(data\.length === 1 && repeats\(data\[0\]\)\)\) \{/.test(js), true);
const plainName = lift(js, ['plainName']);
check('(v) the gallery prints "Maharashtra · Bihar · Delhi"', plainName('Mah\u0101r\u0101shtra \u00b7 Bih\u0101r \u00b7 Delhi'), 'Maharashtra \u00b7 Bihar \u00b7 Delhi');
check('and leaves a plain name alone', plainName('Karnataka'), 'Karnataka');
check('the gallery line goes through it', /\[i\.org, plainName\(i\.regionLabel\)\]\.filter\(Boolean\)\.join/.test(js), true);

console.log('\n  the design notes');
check('DESIGN.md says the card docks at the right', /docked at the right/i.test(design), true);
check('and that discs are ink', /counted disc[^\n]*ink/i.test(design), true);

console.log('\n  a question needs 30% of places to be a key');
check('the threshold is 30%', /var QUESTION_MIN_REACH = 0\.30;/.test(js), true);
check('a question under it is marked, not dropped, so cards keep its answer', /var tooFew = Boolean\(isQuestion && !committed && named \/ feats\.length < QUESTION_MIN_REACH\);/.test(js), true);
check('and the panel leaves its tick out', /if \(opt\.tooFew\) return;/.test(js), true);

console.log('\n  the follow-ups to the wide-screen layout (1 Jan 2027)');
{
  // the way back, run for real against a stand-in button: wide words on a wide screen, the mode's own back on a phone
  const m = /var WIDE_WAY_BACK = [\s\S]*?\n  function sayWayBack\(\) \{[\s\S]*?\n  \}\n/.exec(js);
  check('the way-back code is there to run', Boolean(m), true);
  const back = { lastChild: { nodeType: 3, nodeValue: 'This map' }, attrs: { 'aria-label': 'Back to the panel' },
    getAttribute(k) { return this.attrs[k]; }, setAttribute(k, v) { this.attrs[k] = v; }, appendChild() {} };
  let phone = true;
  const say = new Function('onPhone', 'document', 'wayBackWords', (m ? m[0] : '') + '; return sayWayBack;')(
    () => phone, { getElementById: () => back }, () => 'Back to the questions');
  say();
  check('a phone that was never wide keeps its mode\'s words', [back.lastChild.nodeValue, back.attrs['aria-label']], ['This map', 'Back to the panel']);
  phone = false; say();
  check('a wide screen says what it goes back to', [back.lastChild.nodeValue, back.attrs['aria-label']], ['Back to the questions', 'Back to the questions']);
  say();
  check('…and saying it twice does not lose the phone\'s words', back._phoneWords, { text: 'This map', label: 'Back to the panel' });
  phone = true; say();
  check('narrowed to a phone with the card open, the mode\'s own words come back', [back.lastChild.nodeValue, back.attrs['aria-label']], ['This map', 'Back to the panel']);
  back.lastChild.nodeValue = 'Around here'; back.attrs['aria-label'] = 'Back to the list nearby'; say();
  check('words a mode sets afterwards on a phone are left alone', back.lastChild.nodeValue, 'Around here');

  // the key strip: a click on it is not a click on empty map
  const k = /function onKeyStrip\(e\) \{[\s\S]*?\n  \}\n/.exec(js);
  const strip = { hidden: false, offsetHeight: 40, getBoundingClientRect: () => ({ left: 420, right: 900, top: 70, bottom: 110 }) };
  let modeStrip = null;
  const on = new Function('document', (k ? k[0] : 'function onKeyStrip(){}') + '; return onKeyStrip;')({ getElementById: () => strip, querySelector: () => modeStrip });
  check('a click on the strip\'s words is on the strip', on({ originalEvent: { clientX: 500, clientY: 90 } }), true);
  check('a click beside it is not', on({ originalEvent: { clientX: 500, clientY: 300 } }), false);
  strip.hidden = true;
  check('a hidden strip is never in the way', on({ originalEvent: { clientX: 500, clientY: 90 } }), false);
  modeStrip = { hidden: false, offsetHeight: 48, getBoundingClientRect: () => ({ left: 422, right: 693, top: 66, bottom: 114 }) };
  check('the key a mode draws on the map counts as the strip too', on({ originalEvent: { clientX: 500, clientY: 90 } }), true);
  check('the empty-map click asks it before closing a card', /if \(CARD\.open && !onKeyStrip\(e\) && !clusterAt\(e\.point\)/.test(js), true);
  check('a folded panel that opens for a card still moves a place out from under it',
    /!panel\.classList\.contains\("collapsed"\) \|\| panel\.classList\.contains\("card-mode"\)/.test(js), true);
  check('the markup no longer says a wide screen never shows the card', /On a wide screen it is never shown/.test(html), false);
}

console.log('\n  ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
