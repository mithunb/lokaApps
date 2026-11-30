/* Writing an atlas's own overlay — manifest.local.json and a layer's places.
 *
 * It lives apart from imports.js so that a tool run by hand on the server can
 * write a layer the way the server writes it (the same history copy, the same
 * atomic rename, the same replace-in-place) WITHOUT loading jobs.js: that
 * module, the moment it is imported, reads the job list and clears the working
 * folder of any build it finds recorded as running. A script run while the
 * server is building an atlas would take that build's folder away.
 *
 * imports.js commitLayer is this, and nothing else.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { trimFeatureCollection } from './coords.js';

/* Fingerprint the data a layer holds — the same one ingest writes on a stanza
   as contentHash, so a layer rewritten in place gets a new ?v= and no cached
   copy of the old places is served. */
export function hashRows(rows) {
  return crypto.createHash('sha256').update(JSON.stringify(rows || [])).digest('hex').slice(0, 16);
}

/* Is this path the atlas's own, and a plain file or folder?
   A layer's source is checked for ".." already, which a symlink walks straight
   past: a file replaced by a link to somewhere else would be rewritten at the
   other end. Nothing here follows a link, inside the atlas or out. */
export function ownPath(dir, file) {
  try {
    // the folder's own real path first: a temporary folder, or any atlas under a
    // linked parent, is still its own place — it is the LAST step that matters
    const base = fs.realpathSync(dir);
    const full = path.resolve(base, file);
    if (fs.lstatSync(full).isSymbolicLink()) return '';
    const real = fs.realpathSync(full);
    return (real === base || real.startsWith(base + path.sep)) ? real : '';
  } catch { return ''; }
}

/* Every step on the way to a file is the atlas's own, the file included when
   it exists. Answers '' for a path that is fine, or a line saying what is
   wrong, for a caller to print and skip. */
export function whyNotOwn(dir, file) {
  let base;
  try {
    if (fs.lstatSync(dir).isSymbolicLink()) return 'its folder is a link to somewhere else';
    base = fs.realpathSync(dir);
  } catch { return 'its folder could not be read'; }
  const full = path.resolve(base, file);
  if (!full.startsWith(base + path.sep) && full !== base) return file + ' is outside the atlas';
  if (!fs.existsSync(full)) return '';
  return ownPath(dir, file) ? '' : file + ' is a link to a file outside the atlas';
}

export function readLocal(dir) {
  try {
    const local = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.local.json'), 'utf8'));
    return local && typeof local === 'object' && !Array.isArray(local) ? local : null;
  } catch { return null; }
}

/* A copy of the overlay as it stands, kept under .history beside it. Taken
   before every write, so the version before any change is always on disk. */
export function keepHistory(dir) {
  try {
    const file = path.join(dir, 'manifest.local.json');
    const hist = path.join(dir, '.history');
    fs.mkdirSync(hist, { recursive: true });
    if (fs.existsSync(file)) {
      const to = path.join(hist, 'manifest.local.' + Date.now() + '.json');
      fs.copyFileSync(file, to);
      return to;
    }
  } catch { /* a history copy is a courtesy, never the thing being saved */ }
  return '';
}

// written beside the file and renamed over it, so a reader never sees half of one
export function writeLocal(dir, local) {
  const file = path.join(dir, 'manifest.local.json');
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(local, null, 1));
  fs.renameSync(tmp, file);
  return file;
}

/* A layer's stanza and its places, written where the atlas keeps them.
   Replace in place. Filtering then pushing sent an edited layer to the end,
   which is not just a list reordering: contributed layers draw in this order,
   so changing a layer's colour also moved it above everything it used to sit
   under. A layer that is being replaced keeps its index; a new one appends. */
export function putLayer(dir, stanza, sourceFile, geojson) {
  keepHistory(dir);
  /* The places first, the stanza last, each written beside itself and renamed
     over: a reader never sees half a file, and a stop in between leaves places
     whose layer still names the question — which the viewer draws as it always
     did, and the next run of the one-time check finishes. */
  // six decimals, as the map builder writes its own layers (coords.js says why)
  if (geojson) {
    const to = path.join(dir, sourceFile);
    fs.writeFileSync(to + '.tmp', JSON.stringify(trimFeatureCollection(geojson)));
    fs.renameSync(to + '.tmp', to);
  }
  const local = readLocal(dir) || { layers: [] };
  local.layers = local.layers || [];
  const at = local.layers.findIndex((l) => l && l.id === stanza.id);
  if (at >= 0) local.layers[at] = stanza;
  else local.layers.push(stanza);
  writeLocal(dir, local);
  return { layerId: stanza.id };
}
