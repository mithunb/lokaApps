// Constrained layer-spec → manifest fragment. Gemini only ever fills the spec
// (enums + column names); THIS code builds the actual stanza, so the dangerous
// manifest surface (tile URLs, raster types, raw expressions) is unreachable.

import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

/* The one rule for which columns may go on a place's card, shared with the
   viewer (atlas/label-rules.js, whyNotOnCard / cardColumnsOf): what this
   builder would put on a card and what the card shows must be one list. */
const LABELS = createRequire(import.meta.url)(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'atlas', 'label-rules.js'));

// Curated ramps in the atlas's rustic-pastel register (light → dark). The
// single-hue sequential ramps stay readable with any colour-vision deficiency
// because lightness — not hue — carries the order. The diverging pair runs
// brown↔teal: red↔green diverging ramps collapse either side of their midpoint
// for deuteranopes (the two middle classes of the old rdylgn were 4.4 ΔE00
// apart once simulated, i.e. the same colour).
export const PALETTES = {
  // The atlas's own ramp (DESIGN.md §2): five steps, light → dark, that stay
  // in lightness order under deuteranopia (L* 96 → 86 → 74 → 59 → 43). Every
  // shaded layer that is not about water uses it; marigoldRamp() below gives
  // it at any other number of steps.
  marigold: ['#FBF1D9', '#F4CF82', '#E9A237', '#D2692A', '#A8321A'],
  // Water stays blue: rainfall, surface water, flood depth.
  blues: ['#e6ebec', '#c2d2d8', '#93b1bd', '#6690a1', '#446e80', '#2d4f5e'],
  brteal: ['#8a5a25', '#bb8f4e', '#e2cfa4', '#9fc7bd', '#4e8f86', '#2c625d'],
  tealbr: ['#2c625d', '#4e8f86', '#9fc7bd', '#e2cfa4', '#bb8f4e', '#8a5a25'],
};
// The four single-hue ramps retired in September 2026 for marigold. Kept only
// so deploy/migrate-ramps-marigold.mjs can recognise them in a built atlas;
// nothing paints with them any more.
export const RETIRED_RAMPS = {
  greens: ['#e7e3d8', '#cdd3b4', '#a9bd8e', '#7f9c65', '#566f42', '#39502f'],
  rust: ['#f0e6dd', '#e0c4ab', '#cb9c77', '#b06f47', '#8f4d2c', '#6e371d'],
  ylorbr: ['#efe6d9', '#ddc4a0', '#caa06f', '#a8703f', '#824e26', '#5e3618'],
  purples: ['#e9e4ea', '#cfc3d4', '#ac97b6', '#8a6e96', '#6a4d75', '#4c3454'],
};
// Retired ramp names keep resolving, at the same polarity (low → high), so a
// spec saved before the swap still applies instead of silently falling back.
export const PALETTE_ALIASES = {
  rdylgn: 'brteal', gnrd: 'tealbr',
  greens: 'marigold', rust: 'marigold', ylorbr: 'marigold', purples: 'marigold',
};
export function rampFor(name) {
  return PALETTES[name] || PALETTES[PALETTE_ALIASES[name]] || PALETTES.marigold;
}
export function isMarigold(name) {
  return rampFor(name) === PALETTES.marigold;
}

// Marigold at any number of steps, light → dark. The five anchors are spaced
// evenly and the steps between them are mixed in CIELAB, where equal distances
// look like equal changes, so a six- or seven-class layer keeps every class
// instead of losing one to a five-step ramp. n = 5 gives the anchors exactly.
function hexToLab(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const [fx, fy, fz] = [
    (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047,
    0.2126729 * r + 0.7151522 * g + 0.0721750 * b,
    (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883,
  ].map((t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116));
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
function labToHex([L, a, b]) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = (f) => (f ** 3 > 216 / 24389 ? f ** 3 : (116 * f - 16) / (24389 / 27));
  const X = inv(fx) * 0.95047, Y = inv(fy), Z = inv(fz) * 1.08883;
  return '#' + [
    3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z,
    -0.9692660 * X + 1.8760108 * Y + 0.0415560 * Z,
    0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z,
  ].map((c) => {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0').toUpperCase();
  }).join('');
}
export function marigoldRamp(n) {
  const anchors = PALETTES.marigold;
  n = Math.floor(Number(n) || anchors.length);
  if (n === anchors.length) return [...anchors];
  if (n < 2) return [anchors[0]];
  const labs = anchors.map(hexToLab);
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * (anchors.length - 1);
    const k = Math.min(anchors.length - 2, Math.floor(t)), f = t - k;
    if (f < 1e-9) out.push(anchors[k]);
    else if (f > 1 - 1e-9) out.push(anchors[k + 1]);
    else out.push(labToHex(labs[k].map((v, j) => v + (labs[k + 1][j] - v) * f)));
  }
  return out;
}
// Named single colours a HUMAN picks for a whole layer — brand choices, not
// auto-assignment, so they stay exactly as chosen. The seven-colour point set
// by its own names; the old names keep resolving, to the new value of the
// same name, so a saved spec still applies.
export const MARKER_COLORS = {
  sindoor: '#C9402B', leaf: '#2A6B41', marigold: '#E9A237', blue: '#3A7FA1',
  stone: '#A39E94', ink: '#26231F', turmeric: '#B99A1C',
  rust: '#C9402B', moss: '#2A6B41', ochre: '#E9A237', sienna: '#D2692A', slate: '#3A7FA1',
};
// AUTO-assigned categorical palette: the seven-colour point set (DESIGN.md
// §2), in order, each with a marker shape of its own — shape carries the
// difference colour cannot. After red-green simulation the closest pair is
// Marigold vs Turmeric (ΔE 8.7), and they never share a shape.
/* Ten since 30 Nov 2026 (Mithun: "extend the number of answers limit to 10
   instead of 8 so that 'What is this place used for?' is shown"). The first
   seven are untouched and in the same order, so no atlas already on a map
   changes colour; plum, sage and wine follow, each with a shape of its own
   (atlas/iconkit.js draws them; atlas/index.html gives them legend swatches).
   Measured with CIEDE2000 on a Viénot dichromatic simulation: the closest
   pair of ten is no closer than the closest pair of the original seven
   (ΔE00 2.3 under deuteranopia and protanopia alike), which is why shape, not
   colour, has always carried the difference. */
export const CATEGORY_COLORS = ['#C9402B', '#2A6B41', '#E9A237', '#3A7FA1', '#A39E94', '#26231F', '#B99A1C', '#6E3F6B', '#4E8F86', '#882255'];
export const CATEGORY_SHAPES = ['dot', 'triangle', 'square', 'diamond', 'dot-outlined', 'square-hollow', 'triangle-hollow', 'dot-hollow', 'diamond-hollow', 'triangle-down'];
// Paul Tol's colourblind-safe "muted" scheme, the auto palette until September
// 2026, kept by name for anything that asks for it.
export const TOL_COLORS = ['#332288', '#999933', '#44AA99', '#AA4499', '#117733', '#882255', '#88CCEE', '#DDCC77'];
export const CATEGORY_PALETTES = { point: CATEGORY_COLORS, tol: TOL_COLORS };
// warm grey for the residual bucket, apart from every colour in the set.
export const CATEGORY_OTHER = '#7a756c';
// one kind per colour-and-shape; the eleventh and beyond become "other"
export const MAX_CATEGORIES = 10;
export const KINDS = ['markers', 'choropleth', 'line', 'polygon', 'category', 'bubble'];
const MAX_TOTAL_VERTICES = 300000;
const CAT_KEY = '_category';   // derived per-feature primary tag (multi-value columns)

// Multi-value cells like "Culture; Heritage" or "a, b, c". Returns the separator
// if a strong majority of values carry it, else null. ';' wins over ',' (commas
// appear in prose/addresses). Shared by profiling (which column is categorical)
// and rendering (how to colour it) so both agree.
export function detectDelimiter(values) {
  const n = values.length;
  if (!n) return null;
  for (const d of [';', ',']) {
    if (values.filter((v) => String(v).includes(d)).length >= n * 0.4) return d;
  }
  return null;
}
export function primaryToken(value, delim) {
  const s = String(value);
  if (!delim) return s.trim();
  const i = s.indexOf(delim);
  return (i < 0 ? s : s.slice(0, i)).trim();
}
export function splitTokens(value, delim) {
  if (!delim) return [String(value).trim()].filter(Boolean);
  return String(value).split(delim).map((t) => t.trim()).filter(Boolean);
}

/* What a place is called, from its popup stanza: the chosen column, and the
   second one joined after a middle dot when there is one — "Asha Rao · Western
   Ghats Collective". An empty part is dropped, so a person with no
   organisation is just their name; nothing in either is "". The viewer's
   popupTitleText applies the same rule to the same stanza. */
export function placeNameOf(props, popup) {
  if (!popup || !props) return '';
  const cell = (c) => {
    if (!c) return '';
    const v = props[c];
    if (v === undefined || v === null) return '';
    const s = String(v).trim();
    return (s === 'null' || s === 'undefined') ? '' : s;
  };
  return [cell(popup.title), cell(popup.titleAlso)].filter(Boolean).join(' · ');
}

/* The name beside a pin follows the owner's choice, whatever its length — the
   map cuts a sentence at a word (maxChars) and drops a name that would
   collide, so a long column is noisy, never a mess. It used to be written only
   for short, name-like columns (an average under 25 letters, none over 40),
   which left the pins of a layer whose only names were descriptions bare, and
   left an owner choosing a column with no way to see it beside the pin. A
   layer whose rows hold no name at all is still left bare. */
export function pinNamesFor(feats, popup) {
  if (!popup || !popup.title) return undefined;
  const any = feats.some((f) => placeNameOf(f.properties || {}, popup));
  return any ? { property: popup.title } : undefined;
}

// Above this many points a layer is drawn as plain circles instead of pins, which
// costs it the badges, the rows of shapes, the hover and the fan-out. It was 300
// on the assertion that "DOM markers don't scale past this"; nobody had measured
// it. Measured now, on a grid of pins each carrying three rows of shapes:
//
//     300   ~5,700 pieces of page    comfortable
//   1,000  ~19,000                   comfortable
//   3,000  ~57,000                   moves, with the odd visible hitch
//   6,000 ~114,000                   collapses
//
// So the cliff sits between 3,000 and 6,000, and 300 was about ten times more
// cautious than it needed to be. 3,000 is deliberately the same number the upload
// warns about, so the two agree: at 3,001 rows a person is told the map may feel
// slow AND gets circles, rather than being silently given circles at 301.
const MAX_CIRCLE_SWITCH = Number(process.env.ATLAS_MAX_PINS) || 3000;
const CLASS_MIN = 3, CLASS_MAX = 7;
const BUBBLE_MIN_R = 4, BUBBLE_MAX_R = 26;   // px — the proportional-symbol range

// Largest "nice" number (1/2/5 × 10^k) not above x — legend reference values.
function niceBelow(x) {
  if (!(x > 0)) return 0;
  const pow = Math.pow(10, Math.floor(Math.log10(x)));
  const m = x / pow;
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * pow;
}

export function slugifyId(text) {
  const s = String(text || '').toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return s || 'layer';
}

export function quantileBreaks(values, classes) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return [];
  const n = Math.max(CLASS_MIN, Math.min(CLASS_MAX, classes || 5));
  const breaks = [];
  for (let i = 1; i < n; i++) {
    const q = v[Math.min(v.length - 1, Math.floor((v.length * i) / n))];
    if (!breaks.length || q > breaks[breaks.length - 1]) breaks.push(q);
  }
  return breaks;
}

function fmt(x) {
  if (Math.abs(x) >= 1000) return Math.round(x).toLocaleString('en-IN');
  if (Math.abs(x) >= 10) return String(Math.round(x * 10) / 10);
  return String(Math.round(x * 100) / 100);
}

/**
 * Build a manifest layer stanza from a validated spec + the transformed data.
 * spec: {kind, label, group, subgroup?, valueColumn?, unit?, palette?, reverse?,
 *        classCount?, markerColor?, popupTitleColumn?, popupColumns?}
 * feats: GeoJSON features carrying the (whitelisted) properties.
 * Returns {stanza, sourceFile, kindUsed}.
 */
export function buildFragment(spec, feats, existingIds) {
  const kind = KINDS.includes(spec.kind) ? spec.kind : 'markers';
  let id = slugifyId(spec.label);
  let i = 2;
  while (existingIds.includes(id)) id = slugifyId(spec.label) + '-' + i++;
  const sourceFile = 'user-' + id + '.geojson';
  // contributed layers default to their own "Your data" group, not a themed one
  const group = ['base', 'agri', 'eco', 'userdata'].includes(spec.group) ? spec.group : 'userdata';

  const sampleVals = (col) => feats.slice(0, 200)
    .map((f) => (f.properties ? f.properties[col] : undefined))
    .filter((v) => v !== undefined && v !== null && v !== '').map(String);

  const popup = { title: null, fields: [] };
  // The stanza must describe the data it ships with, not the data the spec
  // remembers: a title column that was renamed or dropped upstream produced
  // popups that opened as an empty white box. Only a column the features
  // actually carry may be the title; failing that, fall back to the most
  // readable text column on board.
  const colsAboard = Object.keys((feats[0] && feats[0].properties) || {});
  const hasCol = (c) => c && colsAboard.includes(String(c)) && sampleVals(String(c)).length > 0;
  if (hasCol(spec.popupTitleColumn)) popup.title = String(spec.popupTitleColumn);
  /* A place may be identified by two columns joined — a person and their
     organisation — so the second travels beside the first as `titleAlso`, and
     the viewer joins them (see placeNameOf). Only ever beside a first. */
  if (popup.title && hasCol(spec.popupTitleAlso) && String(spec.popupTitleAlso) !== popup.title) {
    popup.titleAlso = String(spec.popupTitleAlso);
  }
  // a photo column renders as an image at the top of the popup
  if (spec.imageColumn) popup.fields.push({ label: prettify(spec.imageColumn), property: String(spec.imageColumn), type: 'image' });
  /* Every column the owner chose, not the first six: a card scrolls, and a
     choice silently cut at six is a choice taken away (Mithun, 30 Nov 2026,
     "the cards do not show all the information"). CARD_MAX is the upload's own
     column limit, so a pathological sheet still ends. */
  for (const c of (spec.popupColumns || []).filter((c) => !isAnswerColumn(c)).slice(0, LABELS.CARD_MAX)) {
    if (c === popup.title || c === popup.titleAlso || c === spec.imageColumn) continue;
    if (!hasCol(c)) continue;   // a field the data no longer carries says nothing
    const fld = { label: prettify(c), property: String(c) };
    // ';'-delimited columns (labels, categories) render as tag chips — ';' is a
    // deliberate tag separator; commas stay plain text (prose, addresses)
    if (detectDelimiter(sampleVals(c)) === ';') fld.type = 'tags';
    popup.fields.push(fld);
  }
  /* A card with a name and nothing under it is the same silence one step on.
     When nobody has chosen the card's columns at all (the list is absent — a
     first upload whose proposal left it out, Nov 2026), the rows' own readable
     columns are shown. An owner who chose NONE sent an empty list, and that
     stands. */
  const nobodyChose = !Array.isArray(spec.popupColumns);
  /* The photograph is not a line of the card, it leads it, so a layer whose
     only field is its photo column still has nothing to say. */
  const saysSomething = popup.fields.some((f) => f.type !== 'image');
  /* LOKA's own data is composed, not listed: the viewer draws it the LOKA way
     (atlas.js cardFieldsHTML gates its healing on the same test) and leaves
     these columns to it, so the builder must not widen such a layer's card
     either. The ONE test, in the one file both read: lokaShapedRows. */
  const lokaLayer = LABELS.lokaShapedRows(feats);
  if (lokaLayer && ((nobodyChose && !saysSomething) || (!popup.fields.length && !popup.title))) {
    // exactly what this builder has always done for a LOKA layer, untouched
    const looksNumeric = (vals) => vals.length > 0 && vals.every((v) => v !== '' && !Number.isNaN(Number(v)));
    const candidates = colsAboard.filter((c) => {
      if (c.startsWith('_')) return false;
      if (isAnswerColumn(c)) return false;
      if (/^(lat|latitude|lng|lon|long|longitude|x|y)$/i.test(c)) return false;
      const vals = sampleVals(c);
      if (!vals.length) return false;
      if (looksNumeric(vals)) return false;
      if (/(^|_)(id|uuid|guid)$/i.test(c)) return false;
      if (vals.every((v) => /^https?:\/\//i.test(v))) return false;
      return true;
    });
    const tagish = (c) => (detectDelimiter(sampleVals(c)) === ';' ? 0 : 1);
    candidates.sort((a, b) => tagish(a) - tagish(b));
    if (!popup.title) popup.title = candidates.find((c) => tagish(c) === 1) || null;
    for (const c of candidates.filter((c) => c !== popup.title && c !== popup.titleAlso).slice(0, 5)) {
      const fld = { label: prettify(c), property: String(c) };
      if (detectDelimiter(sampleVals(c)) === ';') fld.type = 'tags';
      popup.fields.push(fld);
    }
  } else if ((nobodyChose && !saysSomething) || (!popup.fields.length && !popup.title)) {
    /* Nobody chose this card's columns, or nothing the spec asked for
       survived. A pin that answers a tap with silence reads as broken, so the
       card shows the place's OWN readable columns — every one of them, in the
       file's order, by the one rule the viewer uses (atlas/label-rules.js
       whyNotOnCard). Numbers and dates among them: a count or a year is
       information about the place, and the old fallback dropped them. */
    const shown = LABELS.cardColumnsOf(feats, {
      title: popup.title || undefined, titleAlso: popup.titleAlso || undefined,
      photo: spec.imageColumn ? String(spec.imageColumn) : undefined,
    });
    /* No title either: the first plain column names the places, and the rest
       stay as the card's lines. */
    if (!popup.title) {
      const lead = shown.find((f) => !f.type);
      if (lead) popup.title = lead.property;
    }
    for (const f of shown) {
      if (f.property === popup.title || f.property === popup.titleAlso) continue;
      const fld = { label: prettify(f.property), property: String(f.property) };
      if (f.type) fld.type = f.type;
      popup.fields.push(fld);
    }
  }

  let stanza;
  let derivedKeys = [];
  if (kind === 'category') {
    // colour by the observed distinct values of a column — the values come from
    // the data itself (ordered by frequency), never generated
    const prop = String(spec.categoryColumn || '');
    // multi-value columns ("Culture; Heritage") colour by their PRIMARY tag —
    // derived per-feature in code (not the LLM), stored on a hidden property so
    // MapLibre's match can hit an exact value
    const delim = detectDelimiter(feats.map((f) => (f.properties ? f.properties[prop] : '')).filter(Boolean).map(String));
    const matchProp = delim ? CAT_KEY : prop;
    const counts = new Map();
    for (const f of feats) {
      const v = f.properties ? f.properties[prop] : undefined;
      if (v === undefined || v === null || v === '') continue;
      const rep = (delim ? primaryToken(v, delim) : String(v)).slice(0, 40);
      if (!rep) continue;
      if (delim) f.properties[CAT_KEY] = rep;
      counts.set(rep, (counts.get(rep) || 0) + 1);
    }
    if (delim) derivedKeys = [CAT_KEY];
    const values = [...counts.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
    const kept = values.slice(0, MAX_CATEGORIES);
    let color;
    if (kept.length) {
      color = ['match', ['to-string', ['get', matchProp]]];
      kept.forEach((v, i) => { color.push(v, CATEGORY_COLORS[i % CATEGORY_COLORS.length]); });
      color.push(CATEGORY_OTHER);
    } else {
      color = CATEGORY_OTHER;   // empty column — still renders, just unclassed
    }
    const gt = feats.length && feats[0].geometry ? feats[0].geometry.type : 'Point';
    const isPoint = /Point/.test(gt);
    // a point kind wears the shape that goes with its colour's place in the set
    const shapeAt = (i) => isPoint ? CATEGORY_SHAPES[i % CATEGORY_SHAPES.length]
      : /LineString/.test(gt) ? 'line' : undefined;
    // categorical:true tells the viewer to derive an icon/badge per value
    // (colour + icon reinforce each other — the agreed default)
    const legend = kept.map((v, i) => {
      const it = { color: CATEGORY_COLORS[i % CATEGORY_COLORS.length], label: v, categorical: true };
      const sh = shapeAt(i);
      if (sh) it.shape = sh;
      return it;
    });
    if (values.length > kept.length || !kept.length) {
      const it = { color: CATEGORY_OTHER, label: 'other', categorical: true };
      if (isPoint) it.shape = 'dot'; else if (/LineString/.test(gt)) it.shape = 'line';
      legend.push(it);
    }
    const base = {
      id, group, source: sourceFile,
      label: String(spec.label).slice(0, 60), default: true,
      legend,
      popup: { title: popup.title || 'name', fields: popup.fields },
      userLayer: true,
    };
    if (/Point/.test(gt) && feats.length <= MAX_CIRCLE_SWITCH) {
      // within the pin budget → marker pins, which can carry a colour per kind and
      // the rows of shapes beside them (see MAX_CIRCLE_SWITCH above)
      const markers = {};
      kept.forEach((v, i) => { markers[v] = { color: CATEGORY_COLORS[i % CATEGORY_COLORS.length], shape: shapeAt(i) }; });
      stanza = { ...base, type: 'marker', markerBy: matchProp, markers,
        markerDefault: { color: CATEGORY_OTHER }, categoryIcons: true,
        label_text: pinNamesFor(feats, popup) };
    } else if (/Point/.test(gt)) {
      stanza = { ...base, type: 'circle',
        paint: { radius: 5, color, strokeColor: '#F5F1E6', strokeWidth: 1.2 } };
    } else if (/LineString/.test(gt)) {
      stanza = { ...base, type: 'line',
        paint: { color, width: Math.min(6, Math.max(0.5, Number(spec.lineWidth) || 2.5)), opacity: 0.9 } };
    } else {
      stanza = { ...base, type: 'fill',
        paint: { fillColor: color, fillOpacity: Math.min(0.9, Math.max(0.15, Number(spec.fillOpacity) || 0.55)),
                 outlineColor: '#5c544a', outlineWidth: 0.5 } };
    }
  } else if (kind === 'line') {
    const color = MARKER_COLORS[spec.lineColor] || MARKER_COLORS[spec.markerColor] || MARKER_COLORS.rust;
    const width = Math.min(6, Math.max(0.5, Number(spec.lineWidth) || 2));
    const paint = { color, width, opacity: 0.9 };
    if (spec.lineDash) paint.dash = [2, 1.6];
    stanza = {
      id, group, type: 'line', source: sourceFile,
      label: String(spec.label).slice(0, 60), default: true,
      paint,
      legend: [{ color, label: String(spec.label).slice(0, 40), shape: spec.lineDash ? 'dashed' : 'line' }],
      popup: { title: popup.title || 'name', fields: popup.fields },
      userLayer: true,
    };
  } else if (kind === 'polygon') {
    const color = MARKER_COLORS[spec.fillColor] || MARKER_COLORS[spec.markerColor] || MARKER_COLORS.moss;
    const fillOpacity = Math.min(0.9, Math.max(0.15, Number(spec.fillOpacity) || 0.45));
    const paint = { fillColor: color, fillOpacity };
    if (spec.outline !== false) { paint.outlineColor = '#5c544a'; paint.outlineWidth = 0.8; }
    /* A shape on its own is only findable if it is big enough to see, and on a
       map of a whole country most are not: on the multispecies atlas a
       neighbourhood measured 0 by 0 pixels at the opening view and a tiger
       reserve 6 by 10, so two of eleven people were not on their own map. Every
       shape gets a dot at its middle and its name beside it — the shape says
       how far the work reaches, the dot says somebody is there. */
    const nameProp = popup.title || 'name';
    stanza = {
      id, group, type: 'fill', source: sourceFile,
      label: String(spec.label).slice(0, 60), default: true,
      paint,
      centreMarks: true,
      label_text: {
        property: nameProp, size: 12, color: '#33402B',
        haloColor: '#ffffff', haloWidth: 2,
        // Below the dot, clear of it at every size the dot grows to.
        offset: [0, 1.1],
      },
      legend: [{ color, label: String(spec.label).slice(0, 40) }],
      popup: { title: nameProp, fields: popup.fields },
      userLayer: true,
    };
  } else if (kind === 'choropleth') {
    const prop = String(spec.valueColumn || '');
    const values = feats.map((f) => Number(f.properties[prop])).filter(Number.isFinite);
    // Marigold is resampled to however many classes the numbers actually make,
    // so every class gets its own step across the whole light → dark range. The
    // fixed ramps (blues, the diverging pair) still cap the class count at
    // their length — a class past the end would be painted with nothing.
    const marigold = isMarigold(spec.palette);
    const fixed = rampFor(spec.palette);
    const breaks = quantileBreaks(values, marigold ? (spec.classCount || 5) : Math.min(spec.classCount || 5, fixed.length));
    const ramp = marigold ? marigoldRamp(breaks.length + 1) : fixed;
    const colors = spec.reverse ? [...ramp].reverse() : ramp;
    const used = colors.slice(0, breaks.length + 1);
    const expr = ['step', ['get', prop], used[0]];
    breaks.forEach((b, j) => { expr.push(b, used[j + 1]); });
    const legend = used.map((color, j) => ({
      color,
      label: j === 0 ? '< ' + fmt(breaks[0] != null ? breaks[0] : 0)
        : j === used.length - 1 ? '≥ ' + fmt(breaks[j - 1])
        : fmt(breaks[j - 1]) + '–' + fmt(breaks[j]),
    }));
    if (spec.unit) legend.push({ color: 'transparent', label: '(' + String(spec.unit).slice(0, 20) + ')', faint: true });
    stanza = {
      id, group, type: 'fill', source: sourceFile,
      label: String(spec.label).slice(0, 60), default: true,
      // the Block hairline, so the palest class still reads against the ground
      paint: { fillColor: expr, fillOpacity: 0.72, outlineColor: '#8C8985', outlineWidth: 0.7 },
      legend,
      popup: { title: popup.title || 'name', fields: popup.fields },
      userLayer: true,
    };
  } else if (kind === 'bubble') {
    // proportional symbols: the circle's AREA carries the number, so radius
    // follows sqrt(value) — the honest encoding for absolute counts (shading
    // suits rates and averages). Fixed pixel radii, so bubbles keep their
    // meaning at every zoom instead of swallowing the map when zoomed out.
    const prop = String(spec.valueColumn || '');
    const color = MARKER_COLORS[spec.markerColor] || MARKER_COLORS.rust;
    const values = feats.map((f) => Number(f.properties ? f.properties[prop] : NaN))
      .filter((v) => Number.isFinite(v) && v > 0);
    const vmax = values.length ? Math.max(...values) : 0;
    const radius = vmax > 0
      ? ['interpolate', ['linear'],
         ['sqrt', ['max', 0, ['to-number', ['get', prop], 0]]],
         0, BUBBLE_MIN_R, Math.sqrt(vmax), BUBBLE_MAX_R]
      : 5;   // no usable numbers — plain dots beat a broken expression
    // three reference circles for the size legend: the max and two nice round
    // values below it (quarter / sixteenth of max → clearly distinct radii)
    const sizeLegend = [];
    if (vmax > 0) {
      const seen = new Set();
      for (const v of [vmax, vmax / 4, vmax / 16]) {
        const nice = niceBelow(v);
        if (nice <= 0 || seen.has(nice)) continue;
        seen.add(nice);
        sizeLegend.push({
          radius: Math.round((BUBBLE_MIN_R + (BUBBLE_MAX_R - BUBBLE_MIN_R) * Math.sqrt(nice / vmax)) * 10) / 10,
          label: fmt(nice),
          color,
        });
      }
    }
    stanza = {
      id, group, type: 'circle', source: sourceFile,
      label: String(spec.label).slice(0, 60), default: true,
      paint: { radius, color, strokeColor: '#F5F1E6', strokeWidth: 1, opacity: 0.75 },
      sizeLegend: sizeLegend.length ? sizeLegend : undefined,
      // the unit rides the ordinary legend as a faint note, like choropleth's
      legend: spec.unit ? [{ color: 'transparent', label: '(' + String(spec.unit).slice(0, 20) + ')', faint: true }] : undefined,
      popup: { title: popup.title || 'name', fields: popup.fields },
      userLayer: true,
    };
  } else {
    const color = MARKER_COLORS[spec.markerColor] || MARKER_COLORS.rust;
    if (feats.length > MAX_CIRCLE_SWITCH) {
      stanza = {
        id, group, type: 'circle', source: sourceFile,
        label: String(spec.label).slice(0, 60), default: true,
        paint: { radius: 4.5, color, strokeColor: '#F5F1E6', strokeWidth: 1.2 },
        legend: [{ color, label: String(spec.label).slice(0, 40), shape: 'dot' }],
        popup: { title: popup.title || 'name', fields: popup.fields },
        userLayer: true,
      };
    } else {
      stanza = {
        id, group, type: 'marker', source: sourceFile,
        label: String(spec.label).slice(0, 60), default: true,
        marker: { color },
        // long/descriptive titles stay in the popup, never drawn on the map
        label_text: pinNamesFor(feats, popup),
        legend: [{ color, label: String(spec.label).slice(0, 40), shape: 'dot' }],
        popup: { title: popup.title || 'name', fields: popup.fields },
        userLayer: true,
      };
    }
  }
  if (spec.subgroup) stanza.subgroup = String(spec.subgroup).slice(0, 30);
  if (popup.titleAlso && stanza.popup) stanza.popup.titleAlso = popup.titleAlso;
  return { stanza, sourceFile, kindUsed: stanza.type, derivedKeys };
}

/* A question's answer is not a popup line.
   Reading a layer adds a column per question — pattern_1, pattern_2 … — with
   the question's own wording kept separately as the key's name, so the popup
   renders those answers properly: the question, the answer, and the words from
   the place's own line underneath. Left in the ordinary run of popup lines as
   well, the same answer appears a second time under its raw column name, and
   a reader is shown "Pattern 1: Art or Object" — which is the map calling a key
   "Pattern 4" all over again, in the card instead of the panel.

   Judged by the column's shape, not by a list of names, so this holds for a
   layer read before the naming settled as much as for one read tomorrow. */
// a question's answers, and the short name LOKA writes for a place (atlas/reading-rules.js has the one rule)
function isAnswerColumn(col) { return /^pattern_/.test(String(col)) || String(col) === 'loka_name'; }

/* What a column is called on a card.

   This used to end in .slice(0, 40), which cut every survey question in the
   middle of a word: a card read "Name of Organisation or Collective (if a",
   "Which geographic areas do you work in? (", "What best describes your work,
   profile, ". Forty letters is not enough for a question, and a cut that lands
   mid-word reads as a fault rather than as a shortening.

   Three steps, each of which takes something a reader does not need before
   anything readable is touched:

     the aside in brackets at the end — "(if applicable)", "(Please select all
     that apply)" — which is instruction to whoever filled the form, not part of
     what the answer is about;

     everything after the first question or sentence, because a form often
     follows its question with guidance: "Which geographic areas do you work
     in? (Feel free to mention country, village, district...)";

     and only then, if it is still too long, a cut at a word with an ellipsis,
     so a shortening always looks deliberate.

   On the atlas this was written for, the first two steps alone leave every one
   of the eight questions whole. */
export const LABEL_MAX = 72;

export function prettify(col) {
  const raw = String(col);
  /* Underscores are always a stand-in for a space. Hyphens are not — "human-
     friendly" and "Nawegaon-Nagzira" are words, and opening them out damages
     them. So hyphens only open out in a name that has no spaces at all, which
     is the slug case they were meant for: "created-at", "place-tags". */
  let t = (/\s/.test(raw) ? raw.replace(/_+/g, ' ') : raw.replace(/[_-]+/g, ' '))
    .replace(/\s+/g, ' ').trim()
    // "affiliation ?" is how a form wrote it; nobody reads it that way
    .replace(/\s+([?!.,;:])/g, '$1');
  if (t.length > LABEL_MAX) t = t.replace(/\s*\([^()]*\)\s*$/, '').trim();
  if (t.length > LABEL_MAX) {
    const stop = t.search(/[?!.](\s|$)/);
    if (stop > 0) t = t.slice(0, stop + 1).trim();
  }
  if (t.length > LABEL_MAX) {
    const cut = t.slice(0, LABEL_MAX + 1).lastIndexOf(' ');
    t = (cut > 20 ? t.slice(0, cut) : t.slice(0, LABEL_MAX)).replace(/[\s,;:]+$/, '') + '\u2026';
  }
  return t.replace(/^\w/, (c) => c.toUpperCase());
}

/* ---------------- sanitisation ---------------- */

const MAX_FEATURES = 5000;

/* How much of one cell of somebody's own data is kept: ALL of it.

   It was five hundred characters, in two places that did not know about each
   other: at the door (ingestLayer) and again on the way onto the map
   (sanitizeFeatures). Five hundred is shorter than a paragraph. A file of
   wildlife recordings came in with a list of 77 creatures heard at one place,
   1,523 characters of it, and the map was given 26 of them with the 26th
   halfway through its name; the column counting them still said 77. Nobody was
   told. Prose fared worse: a description is routinely longer than this.

   That cut became a twenty-thousand-character ceiling, and then (Mithun,
   24 Nov 2026: "Do not impose any truncation of text while ingesting files
   into the Atlas") nothing at all. There is no ceiling here now, and no
   separator cut: whatever one cell of a file or of a LOKA download says is
   what the layer stores, word for word. What still bounds an upload is the
   size of the request itself (10 MB on /layers/ingest), and an upload past
   that is refused WHOLE, in plain words — never halved, never partly stored.

   A ceiling here was also a standing trap for anything that compares a stored
   cell with its source: the store cut at a separator while the comparison cut
   raw, so an over-ceiling cell read as changed on every LOKA sync for ever.
   With no ceiling that class of bug cannot exist. Keep it that way.

   Limits that protect a PREVIEW, a SEARCH INDEX or a prompt stay where they
   are. They are not this; they apply to a copy, and the data keeps its words. */
export function wholeCell(v) {
  return typeof v === 'string' ? v : String(v == null ? '' : v);
}

/* The web addresses in a value, and nothing else.

   A picture column can arrive holding its addresses wrapped — a list of little
   records, each with an id beside the address it carries. That is far longer
   than the addresses themselves, and every value used to be cut on its way
   onto a map, so a place with three or four photographs was cut through the
   middle of an address: the list stopped being readable, and the map was left
   holding a fragment that loads nothing.

   Kept as the addresses alone, separated the way this product separates
   several of anything, a cut falls between whole addresses instead of
   through one — and far fewer of them reach one at all, because the wrapping
   was most of the length. Measured on a real place: 500 characters held three
   addresses and part of a fourth; the same place as plain addresses is 213,
   and all four survive.

   On the way into a layer there is no cap at all now, so a place with twenty
   photographs keeps all twenty. A caller that is filling something smaller —
   a preview, a card — passes its own limit, and whole addresses only is still
   the rule at whatever limit it passes. */
export function justTheLinks(v, limit) {
  const cap = limit > 0 ? limit : Infinity;
  const out = [];
  const seen = new Set();
  (function take(x, depth) {
    if (x == null || depth > 5) return;
    if (Array.isArray(x)) { x.forEach((y) => take(y, depth + 1)); return; }
    if (typeof x === 'object') {
      for (const k of Object.keys(x)) take(x[k], depth + 1);
      return;
    }
    const str = String(x).trim();
    if (!str) return;
    if (str.charAt(0) === '[' || str.charAt(0) === '{') {
      let parsed = null;
      try { parsed = JSON.parse(str); } catch { parsed = null; }
      if (parsed) { take(parsed, depth + 1); return; }
    }
    // the separators this product puts between several are not part of one
    const found = str.match(/https:\/\/[^\s"'<>\\|;,]+/gi);
    if (found) {
      for (const u of found) {
        const clean = u.replace(/[)\]},.;:'"]+$/, '');
        if (clean && !seen.has(clean)) { seen.add(clean); out.push(clean); }
      }
    }
  })(v, 0);
  if (!out.length) return null;               // nothing to say: leave the value alone
  /* Whole addresses only. If they will not all fit, the ones that do are kept
     and the rest are dropped cleanly, rather than the last one being halved. */
  let joined = '';
  for (const u of out) {
    const next = joined ? joined + '; ' + u : u;
    if (next.length > cap) break;
    joined = next;
  }
  return joined || null;
}

/** Whitelist-copy properties onto null-prototype objects; validate coords.
    outsideAction 'drop' removes points beyond the padded atlas bounds instead
    of only counting them — a visible Check-step decision, not a silent one. */
export function sanitizeFeatures(feats, keepProps, bounds, outsideAction) {
  const out = [];
  let outside = 0, totalVerts = 0;
  const pad = bounds ? padBounds(bounds, 0.5) : null;
  for (const f of feats.slice(0, MAX_FEATURES)) {
    if (!f || !f.geometry) continue;
    if (!validGeom(f.geometry)) continue;
    if (pad) {
      // points by position, lines/polygons by their bbox centre
      const [x, y] = f.geometry.type === 'Point' ? f.geometry.coordinates : bboxCenter(f.geometry);
      if (x < pad[0] || x > pad[2] || y < pad[1] || y > pad[3]) {
        outside++;
        if (outsideAction === 'drop') continue;
      }
    }
    totalVerts += countVerts(f.geometry);
    if (totalVerts > MAX_TOTAL_VERTICES) break;
    const props = Object.create(null);
    for (const k of keepProps) {
      const v = f.properties ? f.properties[k] : undefined;
      if (v === undefined || v === null) continue;
      props[k] = typeof v === 'number' && Number.isFinite(v) ? v : wholeCell(v);
    }
    out.push({ type: 'Feature', properties: { ...props }, geometry: f.geometry });
  }
  return { features: out, outside, dropped: feats.length - out.length };
}

function padBounds(b, frac) {
  // manifest bounds are [[w,s],[e,n]]
  const w = b[0][0], s = b[0][1], e = b[1][0], n = b[1][1];
  const dx = (e - w) * frac, dy = (n - s) * frac;
  return [w - dx, s - dy, e + dx, n + dy];
}

function bboxCenter(g) {
  let w = 180, s = 90, e = -180, n = -90;
  (function walk(c) {
    if (typeof c[0] === 'number') {
      if (c[0] < w) w = c[0]; if (c[0] > e) e = c[0];
      if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1];
    } else c.forEach(walk);
  })(g.coordinates);
  return [(w + e) / 2, (s + n) / 2];
}

function countVerts(g) {
  let n = 0;
  (function walk(c) {
    if (typeof c[0] === 'number') { n++; return; }
    c.forEach(walk);
  })(g.coordinates);
  return n;
}

function validGeom(g) {
  if (!g || typeof g !== 'object') return false;
  if (!['Point', 'MultiPoint', 'Polygon', 'MultiPolygon', 'LineString', 'MultiLineString'].includes(g.type)) return false;
  let ok = true, count = 0;
  (function walk(c) {
    if (!ok || !Array.isArray(c)) { ok = false; return; }
    if (typeof c[0] === 'number') {
      count++;
      if (c.length < 2 || !Number.isFinite(c[0]) || !Number.isFinite(c[1]) ||
          c[0] < -180 || c[0] > 180 || c[1] < -90 || c[1] > 90) ok = false;
    } else c.forEach(walk);
  })(g.coordinates);
  return ok && count > 0 && count < 200000;
}
