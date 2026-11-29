// Data-import sessions for the layer workbench: session persistence, draft
// preview datasets, and the manifest.local.json overlay commit.
//
// Draft preview trick (zero engine changes): a draft dataset folder
// atlas/datasets/<id>--draft-<importId>/ holds a manifest whose existing layer
// sources are rewritten to "../<id>/<file>" (the browser resolves them against
// the real folder) plus the proposed layer + its geojson. The preview iframe
// is just the real viewer with ?dataset=<id>--draft-<importId>.
//
// Commit is git-safe: user layers go to manifest.local.json + user-*.geojson
// (both gitignored), merged by the viewer at load time — a `git pull` on the
// server never conflicts with org-added layers.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './registry.js';
import { DATASETS_ROOT, PRIVATE_ROOT } from './jobs.js';
import { detectDelimiter, prettify, pinNamesFor } from '../fragment.js';
// the one copy of the column rules the viewer uses (atlas/label-rules.js)
import { LABELS } from './short-labels.js';
import { trimFeatureCollection } from './coords.js';

const IMPORTS_DIR = path.join(DATA_DIR, 'imports');
const TTL_MS = 24 * 3600 * 1000;
/* An import whose layer went onto an atlas with rows still needing a place
   (skipped, not found, or put by their neighbours and not yet checked) is
   kept after the commit, so those rows can be fixed from the finished atlas.
   It is let go when the owner has settled or dismissed them, when its layer
   is taken off the atlas, or thirty days after it was last touched —
   whichever comes first. Everything else keeps the plain 24 hours. */
export const REPAIR_TTL_MS = 30 * 24 * 3600 * 1000;
function expired(s) {
  if (s && s.repair) return Date.now() - (s.repair.touchedAt || s.createdAt) > REPAIR_TTL_MS;
  return Date.now() - s.createdAt > TTL_MS;
}

// A built atlas lives under ONE of two roots: public ones the web server can
// serve as static files, private ones outside the web root that only the keyed
// API route serves. A slug can never exist in both — creating an atlas checks
// both — so looking in both is unambiguous. Without it, every upload route
// answered "unknown dataset" for a private atlas, so a private atlas could take
// no data at all.
//
// Callers must NOT read "I got a directory" as "this is public". Anything that
// hands data to a reader makes its own access check — see the gate added to
// /layers/search, which is otherwise open by design.
const DATASET_ROOTS = [DATASETS_ROOT, PRIVATE_ROOT];
export function datasetDir(id) {
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(id)) return null;
  for (const root of DATASET_ROOTS) {
    const dir = path.join(root, id);
    if (!dir.startsWith(root)) continue;
    if (fs.existsSync(path.join(dir, 'manifest.json'))) return dir;
  }
  return null;
}

// Which root a slug (or a draft of it) belongs under. A draft sits beside its
// parent so a private atlas's draft never appears in the public web root.
export function rootForDataset(id) {
  const base = String(id).split('--draft-')[0];
  for (const root of DATASET_ROOTS) {
    if (fs.existsSync(path.join(root, base, 'manifest.json'))) return root;
  }
  return DATASETS_ROOT;
}

export function readManifest(id) {
  const dir = datasetDir(id);
  if (!dir) return null;
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const localFile = path.join(dir, 'manifest.local.json');
  let local = null;
  if (fs.existsSync(localFile)) local = JSON.parse(fs.readFileSync(localFile, 'utf8'));
  return { manifest, local, dir };
}

export function mergedLayers(m) {
  return [...m.manifest.layers, ...((m.local && m.local.layers) || [])];
}

/* ---------------- sessions ---------------- */

export function newImport(data) {
  fs.mkdirSync(IMPORTS_DIR, { recursive: true });
  const id = 'imp_' + crypto.randomBytes(8).toString('hex');
  const session = { id, createdAt: Date.now(), ...data };
  saveImport(session);
  return session;
}
export function saveImport(session) {
  fs.mkdirSync(IMPORTS_DIR, { recursive: true });
  const p = path.join(IMPORTS_DIR, session.id + '.json');
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(session));
  fs.renameSync(tmp, p);
}
export function getImport(id) {
  if (!/^imp_[a-f0-9]{16}$/.test(String(id))) return null;
  try {
    const s = JSON.parse(fs.readFileSync(path.join(IMPORTS_DIR, id + '.json'), 'utf8'));
    if (expired(s)) { discardImport(id); return null; }
    return s;
  } catch { return null; }
}
export function discardImport(id) {
  try { fs.rmSync(path.join(IMPORTS_DIR, id + '.json'), { force: true }); } catch {}
  try { fs.rmSync(path.join(IMPORTS_DIR, id + '.geom.json'), { force: true }); } catch {}
  try { fs.rmSync(path.join(IMPORTS_DIR, id + '.targets.json'), { force: true }); } catch {}
  // remove any draft folder for this import
  try {
    for (const root of DATASET_ROOTS) {
      for (const d of fs.readdirSync(root)) {
        if (d.includes('--draft-' + id.replace('imp_', ''))) {
          fs.rmSync(path.join(root, d), { recursive: true, force: true });
        }
      }
    }
  } catch {}
}

/* The induced category set is persisted per-atlas so a second upload (or a
   partner org's contribution) classifies into the SAME emergent set — coherent
   colours across contributions. Stored next to the dataset, gitignored. */
export function readCatSet(datasetId) {
  const dir = datasetDir(datasetId);
  if (!dir) return [];
  try {
    const s = JSON.parse(fs.readFileSync(path.join(dir, 'categories.local.json'), 'utf8'));
    return Array.isArray(s.categories) ? s.categories : [];
  } catch { return []; }
}
export function writeCatSet(datasetId, categories) {
  const dir = datasetDir(datasetId);
  if (!dir) return;
  const p = path.join(dir, 'categories.local.json');
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ categories }, null, 1));
  fs.renameSync(tmp, p);
}

/* Semantic-search vocabulary: embedded tag/category terms per contributed layer,
   for the viewer's search box. Stored next to the dataset, gitignored, keyed by
   layer id so re-committing a layer refreshes just its terms. */
export function readSearchIndex(datasetId) {
  const dir = datasetDir(datasetId);
  if (!dir) return null;
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'search.local.json'), 'utf8')); }
  catch { return null; }
}
export function writeSearchIndex(datasetId, layerId, entry) {
  // the deoria-bioregion atlas is never written to (standing rule), by name or by where its folder really is
  if (/deoria-bioregion/i.test(String(datasetId))) return;
  writeSearchIndexIn(datasetDir(datasetId), layerId, entry);
}
// the write itself, given the folder; refuses deoria's folder by path and by where a link leads
export function writeSearchIndexIn(dir, layerId, entry) {
  if (!dir) return;
  if (/deoria-bioregion/i.test(String(dir))) return;
  try { if (/deoria-bioregion/i.test(fs.realpathSync(dir))) return; } catch { return; }
  const p = path.join(dir, 'search.local.json');
  let idx = {};
  try { idx = JSON.parse(fs.readFileSync(p, 'utf8')) || {}; } catch { idx = {}; }
  idx[layerId] = entry;
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(idx));
  fs.renameSync(tmp, p);
}

/* Geometry rides in a side file so the session JSON stays small — the
   spatial track can carry ~150k vertices per import. */
export function writeGeoms(importId, geoms) {
  fs.mkdirSync(IMPORTS_DIR, { recursive: true });
  const p = path.join(IMPORTS_DIR, importId + '.geom.json');
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(geoms));
  fs.renameSync(tmp, p);
}
export function readGeoms(importId) {
  if (!/^imp_[a-f0-9]{16}$/.test(String(importId))) return null;
  try { return JSON.parse(fs.readFileSync(path.join(IMPORTS_DIR, importId + '.geom.json'), 'utf8')); }
  catch { return null; }
}

/* geoBoundaries join targets (name→admin matching against the atlas region's
   admin units, materialised once at ingest) live in their own side file too —
   they can be a few MB for a district's worth of villages. Keyed by option id
   (e.g. "geo:ADM4") so the placement step can switch levels without a refetch. */
export function writeGeoTargets(importId, byOption) {
  fs.mkdirSync(IMPORTS_DIR, { recursive: true });
  const p = path.join(IMPORTS_DIR, importId + '.targets.json');
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(byOption));
  fs.renameSync(tmp, p);
}
export function readGeoTargets(importId) {
  if (!/^imp_[a-f0-9]{16}$/.test(String(importId))) return null;
  try { return JSON.parse(fs.readFileSync(path.join(IMPORTS_DIR, importId + '.targets.json'), 'utf8')); }
  catch { return null; }
}
export function listImports(dataset) {
  try {
    return fs.readdirSync(IMPORTS_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => { try { return JSON.parse(fs.readFileSync(path.join(IMPORTS_DIR, f), 'utf8')); } catch { return null; } })
      .filter((s) => s && s.dataset === dataset && !expired(s))
      .map((s) => ({ id: s.id, filename: s.filename || '', createdAt: s.createdAt, label: (s.spec && s.spec.label) || '',
        ...(s.repair ? { repair: { layerId: s.repair.layerId, open: s.repair.open || 0 } } : {}) }));
  } catch { return []; }
}

// Keep a committed import for its rows that still need a place (see REPAIR_TTL_MS).
// One upload can be two layers — outlines, and the rows put on as points
// beside them — so the import names every layer it is kept for.
export function keepForRepair(session, layerId, open, layerIds) {
  const ids = (Array.isArray(layerIds) ? layerIds : []).filter(Boolean);
  if (layerId && !ids.includes(layerId)) ids.unshift(layerId);
  session.repair = { layerId, layerIds: ids, open, touchedAt: Date.now() };
  saveImport(session);
}

// The imports kept for one atlas's rows to fix, whole — the caller checks access.
export function repairsFor(dataset) {
  try {
    return fs.readdirSync(IMPORTS_DIR)
      .filter((f) => /^imp_[a-f0-9]{16}\.json$/.test(f))
      .map((f) => { try { return JSON.parse(fs.readFileSync(path.join(IMPORTS_DIR, f), 'utf8')); } catch { return null; } })
      .filter((s) => s && s.repair && s.dataset === dataset && !expired(s) && !layerGone(s));
  } catch { return []; }
}

// the layer a kept import was for is no longer on its atlas — every one of
// them, when the upload went on as outlines and points both
function layerGone(s) {
  if (!s.repair || !s.dataset) return false;
  let m;
  try { m = readManifest(s.dataset); } catch { return false; }   // unreadable is not gone
  if (!m) return true;
  const ids = (s.repair.layerIds && s.repair.layerIds.length) ? s.repair.layerIds : [s.repair.layerId];
  return !((m.local && m.local.layers) || []).some((l) => ids.includes(l.id));
}
export function sweepImports() {
  try {
    for (const f of fs.readdirSync(IMPORTS_DIR)) {
      const p = path.join(IMPORTS_DIR, f);
      const side = f.match(/^(imp_[a-f0-9]{16})\.(geom|targets)\.json$/);
      if (side) {
        // orphaned side files (session gone) are swept here
        if (!fs.existsSync(path.join(IMPORTS_DIR, side[1] + '.json'))) {
          fs.rmSync(p, { force: true });
        }
        continue;
      }
      if (!f.endsWith('.json')) continue;
      try {
        const s = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (expired(s) || layerGone(s)) discardImport(s.id);
      } catch { fs.rmSync(p, { force: true }); }
    }
  } catch {}
}

/* ---------------- draft preview dataset ---------------- */

export function writeDraft(datasetId, importId, stanza, sourceFile, geojson, replacingId) {
  const m = readManifest(datasetId);
  if (!m) throw new Error('dataset not found');
  const suffix = importId.replace('imp_', '');
  const draftId = datasetId + '--draft-' + suffix;
  // beside its parent, whichever root that is: a private atlas's draft must not
  // land in the public web root, and the '../<id>/' sources written below only
  // resolve when draft and parent share a root
  const draftDir = path.join(rootForDataset(datasetId), draftId);
  fs.rmSync(draftDir, { recursive: true, force: true });
  fs.mkdirSync(draftDir, { recursive: true });

  const draft = JSON.parse(JSON.stringify(m.manifest));
  // point existing sources back at the real folder
  for (const L of draft.layers) {
    if (L.source && !/^(https?:)?\//.test(L.source)) L.source = '../' + datasetId + '/' + L.source;
  }
  if (draft.branding && draft.branding.logo) draft.branding.logo = '../' + datasetId + '/' + draft.branding.logo;
  // committed user layers too — except the one being edited, which the proposal
  // stands in for, at its own place in the order so the preview draws honestly
  let stood = false;
  if (m.local && m.local.layers) {
    for (const L of m.local.layers) {
      if (replacingId && L.id === replacingId) { draft.layers.push(stanza); stood = true; continue; }
      const c = JSON.parse(JSON.stringify(L));
      if (c.source && !/^(https?:)?\//.test(c.source)) c.source = '../' + datasetId + '/' + c.source;
      draft.layers.push(c);
    }
  }
  if (!stood) draft.layers.push(stanza);   // the proposal, its source local to the draft dir
  draft.id = draftId;
  draft.focusLayer = stanza.id;        // preview zooms to the proposed layer

  // trimmed exactly as the commit will be, so the preview is what lands
  fs.writeFileSync(path.join(draftDir, sourceFile), JSON.stringify(trimFeatureCollection(geojson)));
  fs.writeFileSync(path.join(draftDir, 'manifest.json'), JSON.stringify(draft));
  return draftId;
}

/* ---------------- commit (overlay) ---------------- */

export function commitLayer(datasetId, stanza, sourceFile, geojson) {
  const m = readManifest(datasetId);
  if (!m) throw new Error('dataset not found');
  const localFile = path.join(m.dir, 'manifest.local.json');
  const local = m.local || { layers: [] };

  // history snapshot
  try {
    const hist = path.join(m.dir, '.history');
    fs.mkdirSync(hist, { recursive: true });
    if (fs.existsSync(localFile)) {
      fs.copyFileSync(localFile, path.join(hist, 'manifest.local.' + Date.now() + '.json'));
    }
  } catch {}

  // six decimals, as the map builder writes its own layers (coords.js says why)
  fs.writeFileSync(path.join(m.dir, sourceFile), JSON.stringify(trimFeatureCollection(geojson)));
  // Replace in place. Filtering then pushing sent an edited layer to the end,
  // which is not just a list reordering: contributed layers draw in this order,
  // so changing a layer's colour also moved it above everything it used to sit
  // under. A layer that is being replaced keeps its index; a new one appends.
  local.layers = local.layers || [];
  const at = local.layers.findIndex((l) => l.id === stanza.id);
  if (at >= 0) local.layers[at] = stanza;
  else local.layers.push(stanza);
  const tmp = localFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(local, null, 1));
  fs.renameSync(tmp, localFile);
  return { layerId: stanza.id };
}

// Everything a layer owns goes when the layer does: its geometry, its search
// vocabulary and its embedding binary. Leaving the last two behind was
// survivable while they were a few KB of JSON; a .vec file is megabytes, and a
// stale index answers searches for places that are no longer on the map.
export function dropSearchIndex(datasetId, layerId) {
  const dir = datasetDir(datasetId);
  if (!dir) return;
  const idx = readSearchIndex(datasetId);
  if (idx && Object.prototype.hasOwnProperty.call(idx, layerId)) {
    delete idx[layerId];
    const p = path.join(dir, 'search.local.json');
    const tmp = p + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(idx));
      fs.renameSync(tmp, p);
    } catch {}
  }
  // same name the search section builds; guarded so a layer id can never
  // reach outside the dataset directory
  if (/^[a-z0-9][a-z0-9-]{0,80}$/.test(String(layerId))) {
    try { fs.rmSync(path.join(dir, 'search-' + layerId + '.vec'), { force: true }); } catch {}
  }
}

/* The two things about a layer an owner can change without rebuilding it: what
   it is called, and which column names each place. Everything else in a layer's
   look is decided by the reading now, so editing used to mean a whole draft
   copy, a preview and a commit — which is a great deal of machinery for setting
   a name. This writes the two strings and stops.

   The name is written in the three places a layer keeps it, because they had
   already drifted apart once: the stanza's own label, the spec the next build
   starts from, and the single-entry legend a marker layer carries. */
/* What a column is called on a card, and how it is drawn. Two rules: the name
   as buildFragment writes it, and a ';'-separated column drawn as chips rather
   than as a line of text.

   The naming rule used to be copied here rather than imported, on the grounds
   that it was two lines and better read than fetched. It has now grown teeth —
   it drops a trailing aside, keeps the first question, and only then shortens —
   and a copy of that would drift within a week. The comment it replaces already
   warned that these two had drifted apart once. One copy, imported. */
function cardFieldFor(col, values, imageColumn) {
  const f = { label: prettify(col), property: String(col) };
  if (col === imageColumn) f.type = 'image';
  /* A column of links to recordings is drawn as the card's player, never as
     chips of web addresses (Mithun, 28 Nov 2026). The owner sees it in the
     card's column list under the words it will show there, by the rule the
     card itself uses (atlas/label-rules.js isSoundColumn). */
  else if (LABELS.isSoundColumn(values)) { f.type = 'sound'; f.label = 'Sound recordings'; }
  else if (detectDelimiter(values) === ';') f.type = 'tags';
  return f;
}

export function relabelLayer(datasetId, layerId, { label, titleColumn, titleAlso, hiddenKeys, cardColumns } = {}) {
  const m = readManifest(datasetId);
  if (!m || !m.local) return null;
  const layer = (m.local.layers || []).find((l) => l.id === layerId);
  if (!layer) return null;
  // the layer's own places, read once, for whichever change below needs them
  let rowsCache = null;
  const rows = () => {
    if (rowsCache) return rowsCache;
    try {
      const gj = JSON.parse(fs.readFileSync(path.join(m.dir, layer.source), 'utf8'));
      rowsCache = (gj.features || []).map((f) => ({ properties: f.properties || {} }));
    } catch { rowsCache = []; }   // the file is unreadable; change nothing that needs it
    return rowsCache;
  };

  if (typeof label === 'string' && label.trim()) {
    const name = label.trim().slice(0, 60);
    layer.label = name;
    if (layer.spec && typeof layer.spec === 'object') layer.spec.label = name;
    // a marker layer's legend is one row, and that row is the layer's name
    if (Array.isArray(layer.legend) && layer.legend.length === 1) layer.legend[0].label = name;
  }
  /* Which column names each place — and, when the owner wants two, which is
     joined after it ("Asha Rao · Western Ghats Collective"). The first is the
     stanza's `popup.title`, as it always was; the second is `popup.titleAlso`,
     absent on every layer nobody has set it on, so an old stanza reads exactly
     as before. An empty second column takes it off. */
  if (typeof titleColumn === 'string' && titleColumn.trim()) {
    const col = titleColumn.trim().slice(0, 60);
    layer.popup = layer.popup || {};
    layer.popup.title = col;
    if (layer.spec && typeof layer.spec === 'object') layer.spec.popupTitleColumn = col;
    if (typeof titleAlso !== 'string') titleAlso = '';   // a new first column starts with no second
  }
  if (typeof titleAlso === 'string') {
    const also = titleAlso.trim().slice(0, 60);
    layer.popup = layer.popup || {};
    if (also && layer.popup.title && also !== layer.popup.title) layer.popup.titleAlso = also;
    else delete layer.popup.titleAlso;
    if (layer.spec && typeof layer.spec === 'object') {
      if (layer.popup.titleAlso) layer.spec.popupTitleAlso = layer.popup.titleAlso;
      else delete layer.spec.popupTitleAlso;
    }
  }
  if (typeof titleColumn === 'string' || typeof titleAlso === 'string') {
    const naming = [layer.popup && layer.popup.title, layer.popup && layer.popup.titleAlso].filter(Boolean);
    /* A column cannot both name a place and be a line on its card — it would
       be printed twice, once as the heading and once beneath it. */
    if (layer.popup.fields) {
      layer.popup.fields = layer.popup.fields.filter((f) => f && naming.indexOf(f.property) < 0);
    }
    /* The name beside each place on the map follows the choice too. An area's
       name is always drawn; a pin's is drawn when any place has one. The rest
       of the stanza — size, colour, halo, the cut — is kept as it was. */
    if (layer.type === 'fill' || layer.type === 'polygon') {
      layer.label_text = Object.assign({}, layer.label_text || {}, { property: layer.popup.title });
    } else if (layer.type === 'marker') {
      const want = pinNamesFor(rows(), layer.popup);
      if (want) layer.label_text = Object.assign({}, layer.label_text || {}, want);
      else delete layer.label_text;
    } else if (layer.label_text && layer.label_text.property) {
      layer.label_text.property = layer.popup.title;
    }
  }

  /* Which of a place's columns show on its card, chosen deliberately rather
     than guessed at. The builder picks five when a layer is first made; this is
     an owner saying which five, or three, or eight.

     Read from the layer's own places rather than trusted from the request: a
     column that is not there cannot be shown, and how a column is DRAWN — chips
     or a line or a picture — is a fact about its contents, not something a
     browser should get to assert. A question's own answers stay out, as they
     are everywhere else: they belong to the key. */
  if (Array.isArray(cardColumns)) {
    const props = rows().map((r) => r.properties);
    if (props.length) {
      const has = new Set(Object.keys(props[0]));
      const imageColumn = (layer.spec && layer.spec.imageColumn) || '';
      const naming = [layer.popup && layer.popup.title, layer.popup && layer.popup.titleAlso].filter(Boolean);
      const wanted = cardColumns
        .map((c) => String(c || '').trim())
        .filter((c) => c && has.has(c) && naming.indexOf(c) < 0 &&
          c.charAt(0) !== '_' && !/^pattern_/.test(c) && c !== 'loka_name')
        .slice(0, 40);
      const seen = new Set();
      layer.popup = layer.popup || {};
      layer.popup.fields = wanted.filter((c) => (seen.has(c) ? false : seen.add(c)))
        .map((c) => cardFieldFor(c, props.map((r) => String(r[c] == null ? '' : r[c])), imageColumn));
      if (layer.spec && typeof layer.spec === 'object') {
        layer.spec.popupColumns = layer.popup.fields.map((f) => f.property);
      }
    }
  }

  /* Questions the owner has taken off the map. The reading still asked them and
     the answers are still on every place — this only decides whether the switch
     is offered. Settling questions once makes a bad one permanent otherwise, and
     asking for a whole new set to be rid of one is a poor trade. An empty list
     is written as nothing at all, so a layer nobody has hidden anything on stays
     as plain as it was. */
  if (Array.isArray(hiddenKeys)) {
    const clean = hiddenKeys
      .map((k) => String(k || '').trim())
      .filter((k) => /^pattern_\d+$/.test(k));
    if (clean.length) layer.hiddenKeys = [...new Set(clean)].slice(0, 12);
    else delete layer.hiddenKeys;
  }

  fs.writeFileSync(path.join(m.dir, 'manifest.local.json'), JSON.stringify(m.local, null, 1));
  return { label: layer.label, titleColumn: (layer.popup && layer.popup.title) || '',
    titleAlso: (layer.popup && layer.popup.titleAlso) || '',
    hiddenKeys: layer.hiddenKeys || [],
    cardColumns: ((layer.popup && layer.popup.fields) || []).map((f) => f.property) };
}

/* The two layers one upload became — its outlines and the rows put on as
   points beside them — each name the other, so the owner's list can say they
   belong together and removing one takes both. One layer alone names nobody. */
export function pairLayers(datasetId, a, b) {
  const m = readManifest(datasetId);
  if (!m || !m.local) return;
  let changed = false;
  for (const l of (m.local.layers || [])) {
    const other = l.id === a ? b : l.id === b ? a : undefined;
    if (other === undefined || (!a && !b)) continue;
    if (other && l.sameFileAs !== other) { l.sameFileAs = other; changed = true; }
    if (!other && l.sameFileAs) { delete l.sameFileAs; changed = true; }
  }
  if (changed) fs.writeFileSync(path.join(m.dir, 'manifest.local.json'), JSON.stringify(m.local, null, 1));
}

export function removeLayer(datasetId, layerId) {
  const m = readManifest(datasetId);
  if (!m || !m.local) return false;
  const keep = (m.local.layers || []).filter((l) => l.id !== layerId);
  if (keep.length === (m.local.layers || []).length) return false;
  const gone = (m.local.layers || []).find((l) => l.id === layerId);
  if (gone && gone.source && /^user-[a-z0-9-]+\.geojson$/.test(gone.source)) {
    try { fs.rmSync(path.join(m.dir, gone.source), { force: true }); } catch {}
  }
  dropSearchIndex(datasetId, layerId);
  m.local.layers = keep;
  const localFile = path.join(m.dir, 'manifest.local.json');
  fs.writeFileSync(localFile, JSON.stringify(m.local, null, 1));
  return true;
}
