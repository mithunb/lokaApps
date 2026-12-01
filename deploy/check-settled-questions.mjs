#!/usr/bin/env node
/* A one-time look at the questions every atlas has already settled on, against
 * the rules a reading applies today.
 *
 *   node deploy/check-settled-questions.mjs                 says what would go; changes nothing
 *   node deploy/check-settled-questions.mjs --apply         takes those questions off the map
 *   node deploy/check-settled-questions.mjs --only <slug>   one atlas
 *   node deploy/check-settled-questions.mjs --json FILE     the same answer as a file a machine can read
 *   --root DIR        look in this folder of atlases instead of the usual two (may be repeated)
 *   node deploy/check-settled-questions.mjs --restore DIR   puts one backup folder back
 *   --stub yes|no|unreachable   a stand-in for the model, for the checks; asks nobody
 *
 * Why it exists. The rules that take a settled question off the map — one read
 * from a column that only says where a place is, one that only picks an item
 * out of a list, one that only counts, and the list rule whose answers leave
 * most of the sortable places with nothing (api/lib/atlas/enrich.js) — only act
 * DURING a reading. An atlas built from an uploaded file is read once and has
 * no way to start another, on purpose: a second reading would replace its
 * questions. So a question the rules now refuse stays where it is. This walks
 * every atlas and applies those same rules to what is already on disk, without
 * re-reading a single place.
 *
 * It asks no new questions, answers no places, renames nothing and rewrites no
 * story. The only thing it can do is take a question off the map, exactly as a
 * reading does: the question's wording, its kinds and the column it was read
 * from go from the layer; its number is remembered as retired so nothing wears
 * it again; its column on the places goes with it, leaving a gap in the
 * numbering; and everything that named it by number — the owner's settings,
 * the story's sentences, Explore's buttons, the hidden keys — lets go of it.
 *
 * The one call it can make is the small yes/no the list rule makes ("are the
 * things these left-out places hold what the question is about?"), through the
 * same models and the same key the server uses (api/.env). Where no question
 * fails a counting test, no call is made at all. If the model cannot be
 * reached, nothing is retired and the run says so.
 *
 * The deoria-bioregion atlas is never opened, in any spelling.
 *
 * Before it writes anything it makes a folder of its own under
 * api/data/atlas/backups/ — <slug>--<when>/ — holding that atlas's
 * manifest.local.json, every layer file this run will rewrite (both halves of
 * a split file), and the kept copy of that layer's answers. The folder is
 * printed; --restore puts all of it back. The usual .history copy is taken
 * too. Nothing is written through a link: an atlas whose folder, settings file
 * or layer file is a symbolic link, or points outside its own folder, is
 * skipped and named. Run it
 * twice and the second run retires nothing: the questions are already gone.
 * The server reads these files from disk on every request, so nothing needs
 * restarting; a visitor with the old page open sees the change on a reload.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as E from '../api/lib/atlas/enrich.js';
import * as overlay from '../api/lib/atlas/overlay.js';
// the one pure helper that takes a retired question out of the kept answers
import * as QUEUE from '../api/lib/atlas/questions-queue.js';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const RULES = createRequire(import.meta.url)(path.join(REPO, 'atlas', 'reading-rules.js'));
const LABELS = createRequire(import.meta.url)(path.join(REPO, 'atlas', 'label-rules.js'));
const DATA_DIR = process.env.LOKA_DATA_DIR || path.join(REPO, 'api', 'data', 'atlas');
// mirrors api/lib/atlas/jobs.js (DATASETS_ROOT, PRIVATE_ROOT); not imported, because
// that module, as it loads, clears the working folder of any build it finds running
const DEFAULT_ROOTS = [path.join(REPO, 'atlas', 'datasets'), path.join(DATA_DIR, 'private-datasets')];
const BACKUPS = path.join(DATA_DIR, 'backups');
const NEVER = 'deoria';
// the server's own number (api/apps/atlas.js AI_CALLS_PER_READING)
const CALLS_PER_ATLAS = 24;

function readJSON(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }
function die(msg) { console.error(msg); process.exit(1); }
// any spelling: a case-insensitive disk would otherwise let "Deoria-Bioregion" through
const refused = (named) => String(named || '').toLowerCase().includes(NEVER);
const say = (s) => console.log(s);
const quoted = (s) => '“' + s + '”';

/* ---------------- what the places and the layers are ---------------- */

/* The layers of an atlas that carry settled questions, each with the places
   the reading would see: its own, plus the other half of its file when it
   shares one (sameFileAs), read as one set in that order. A split file is one
   piece of work, not two. */
function layersWithQuestions(dir) {
  const base = readJSON(path.join(dir, 'manifest.json')) || {};
  const local = readJSON(path.join(dir, 'manifest.local.json'));
  if (!local) return { pieces: [], trouble: [] };
  const all = [...(base.layers || []), ...((local && local.layers) || [])];
  const own = (local.layers || []).filter((L) => L && L.source && /\.geojson$/.test(String(L.source)) &&
    !String(L.source).includes('..'));
  const rowsOf = (L) => {
    const gj = readJSON(path.join(dir, L.source));
    return gj && Array.isArray(gj.features) ? gj : null;
  };
  const out = [], trouble = [], seen = new Set();
  for (const L of own) {
    if (seen.has(L.id)) continue;
    const twin = L.sameFileAs
      ? all.find((x) => x && x.id === L.sameFileAs && x.source && !String(x.source).includes('..')) : null;
    const halves = [L].concat(twin ? [twin] : []).map((half) => ({ layer: half, geojson: rowsOf(half) }));
    if (halves.some((h) => !h.geojson)) {                // places missing or unreadable: named, not passed over in silence
      trouble.push({ id: L.id, label: L.label || L.id, why: 'its places could not be read (missing or not valid JSON)' });
      for (const h of halves) seen.add(h.layer.id);
      continue;
    }
    for (const h of halves) seen.add(h.layer.id);
    const rows = halves.flatMap((h) => h.geojson.features.map((f) => (f && f.properties) || {}));
    // the questions are written on both halves; whichever carries them speaks for the file
    const carrying = halves.map((h) => h.layer).find((x) => RULES.settledQuestions(x, rows).length);
    if (!carrying) continue;
    out.push({ halves, rows, carrying });
  }
  return { pieces: out, trouble };
}

function atlasesIn(roots, only) {
  const found = [], skipped = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const slug of fs.readdirSync(root).sort()) {
      const dir = path.join(root, slug);
      if (slug.startsWith('.') || slug.includes('--draft-')) continue;
      if (!fs.existsSync(path.join(dir, 'manifest.json'))) continue;
      if (refused(slug)) { skipped.push({ slug, why: 'never touched (a standing rule)' }); continue; }
      if (only && slug !== only) continue;
      found.push({ slug, dir });
    }
  }
  return { found, skipped };
}

// an atlas the server is building right now is left alone (api/lib/atlas/jobs.js writes this list)
function building() {
  const jobs = readJSON(path.join(DATA_DIR, 'jobs.json'));
  const busy = new Set();
  for (const j of Array.isArray(jobs) ? jobs : []) {
    if (j && j.slug && (j.status === 'running' || j.status === 'queued')) busy.add(j.slug);
  }
  return busy;
}

/* ---------------- the model, as the server calls it ---------------- */

/* One caller for the whole run, with the server's own ceiling on calls per
   atlas and a note of whether the model could be reached at all. The list
   rule is the only thing that calls it, and only when counting has already
   failed. */
async function makeCaller(stub) {
  const state = { calls: 0, failed: 0, reached: 0, flash: 'stand-in', lite: 'stand-in-lite' };
  let call;
  if (stub) {
    call = async (model, prompt, schema) => {
      if (stub === 'unreachable') throw new Error('the model could not be reached (stand-in)');
      if (schema && schema.properties && schema.properties.about) return { about: stub === 'yes' };
      return {};
    };
  } else {
    /* Which models the server would use is settled at the first call and not
       before: working out their names asks Google what it has, and a run where
       no question fails a counting test must ask nobody anything. */
    state.flash = ''; state.lite = '';
    let known = null;
    call = async (model, prompt, schema, o) => {
      if (!known) {
        const M = await import('./lib-measure.mjs');
        known = await M.loadModels(false);
        state.flash = known.flash; state.lite = known.flashLite;
      }
      const M = await import('./lib-measure.mjs');
      return M.realCall(model || known.flashLite || known.flash, prompt, schema, o);
    };
  }
  let perAtlas = 0;
  const callJSON = async (model, prompt, schema, o) => {
    if (perAtlas >= CALLS_PER_ATLAS) throw new Error('this atlas has used its share of the model');
    perAtlas += 1; state.calls += 1;
    try {
      const out = await call(model, prompt, schema, o);
      state.reached += 1;
      return out;
    } catch (e) { state.failed += 1; throw e; }
  };
  return { callJSON, state, newAtlas: () => { perAtlas = 0; } };
}

/* ---------------- what the rules say about one layer ---------------- */

async function checkLayer({ dir, slug, title, piece, callJSON, models }) {
  const rows = piece.rows;
  const fields = RULES.wordColumns(rows);
  const keep = RULES.settledQuestions(piece.carrying, rows);
  if (!keep.length) return null;
  let places = null;
  const admin = path.join(dir, 'admin.geojson');
  if (fs.existsSync(admin)) { try { places = E.boundaryNamesOf(readJSON(admin)); } catch { places = null; } }
  const layer = piece.carrying;
  const nameCol = (layer.popup && layer.popup.title) || 'name';
  const plan = E.planColumns(rows, fields, {
    nameCol, budget: CALLS_PER_ATLAS, batches: Math.ceil(rows.length / E.CLASSIFY_BATCH), places,
  });
  const rules = E.readingRules({ rows, fields, plan, title, callJSON, models });
  const { retired, askedBefore } = await rules.retireSettled(keep);
  // the column each retired question wears, the way the server finds it (its own, else by wording)
  const labels = layer.keyLabels || {};
  const colOf = (r) => r.col || Object.keys(labels).find((c) => RULES.isQuestionColumn(c) &&
    String(labels[c]).trim() === String(r.question).trim()) || '';
  return {
    layerIds: piece.halves.map((h) => h.layer.id),
    label: layer.label || layer.id,
    places: rows.length,
    /* The plainest true reason first. A question read only from a column that
       says where a place is goes for that reason, whatever else is also true
       of it — the list rule often fits the same question, and "shown as tags
       instead" is not what an owner needs to be told about a district column.
       The rules themselves are untouched; this is the wording. */
    retire: retired.map((r) => ({
      col: colOf(r), question: r.question, columns: r.columns.slice(),
      why: (r.columns.length && r.columns.every((c) => rules.addressColumns.has(c)))
        ? 'it is read only from a column that says where a place is, or who added it — such a column is no longer asked'
        : (r.why || 'that column is no longer asked (where a place is, or who added it)'),
    })).filter((r) => r.col),
    kept: askedBefore.map((q) => ({ col: q.col, question: q.question, columns: (q.columns || []).slice(),
      gaveUp: (q.gaveUp || []).slice() })),
    /* What a FIRST reading of this layer would do today that an older one did
       not (1 Dec 2026): the plain columns it would ask as they are written,
       with their own answers. Counted here, never asked of a model and never
       written — this run only ever takes questions off a map. */
    wouldAsk: plan.passed.filter((p) => p.asksItself).map((p) => {
      const a = E.columnKeyAnswers(rows, p.column);
      return { column: p.column, places: rows.length,
        reached: a.counts.reduce((n, k) => n + k.count, 0),
        answers: a.counts.map((k) => ({ name: k.name, places: k.count })) };
    }),
    /* And the other half of that change: a key the map shows today under
       "More on this map" that would stop being listed, because a question
       already on this layer IS that column (the shared rule). */
    keysNowHidden: Object.keys(labels).filter((c) => RULES.isQuestionColumn(c) && labels[c])
      .map((c) => ({ col: c, question: labels[c], column: String((((layer.keyColumns || {})[c]) || [])[0] || '') }))
      .filter((x) => x.column && LABELS.questionIsTheColumn(layer, x.col, x.column, rows)),
    notes: rules.notes,
  };
}

/* ---------------- taking them off the map ---------------- */

/* Everything this run is about to change, copied first into a folder of its
   own: the atlas's settings file, every layer file that will be rewritten
   (both halves of a split file), and the kept copy of the answers beside the
   reading list. Nothing is written anywhere until this folder exists. */
function backup(dir, slug, piece) {
  const when = new Date().toISOString().replace(/[:.]/g, '-');
  const folder = path.join(BACKUPS, slug + '--' + when);
  if (overlay.ownPath(path.dirname(BACKUPS), path.basename(BACKUPS)) === '' && fs.existsSync(BACKUPS)) {
    throw new Error('the backups folder is a link to somewhere else');
  }
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'where.json'), JSON.stringify({ slug, dir, at: when }, null, 1));
  const copy = (from, name) => { if (fs.existsSync(from)) fs.copyFileSync(from, path.join(folder, name)); };
  copy(path.join(dir, 'manifest.local.json'), 'manifest.local.json');
  for (const half of piece.halves) copy(path.join(dir, half.layer.source), half.layer.source);
  for (const half of piece.halves) {
    const f = answersFileFor(slug, half.layer.id);
    copy(f, 'answers--' + path.basename(f));
  }
  return folder;
}

// where the kept copy of a layer's answers lives (questions-queue.js answersFile)
function answersFileFor(slug, layerId) {
  return path.join(DATA_DIR, 'question-answers',
    String(slug).replace(/[^a-z0-9-]/gi, '_') + '--' + String(layerId).replace(/[^a-z0-9_-]/gi, '_') + '.json');
}

/* Putting a backup folder back exactly as it was. */
function restore(folder) {
  const where = readJSON(path.join(folder, 'where.json'));
  if (!where || !where.dir) return die('that is not a backup folder: ' + folder);
  if (!fs.existsSync(where.dir)) return die('the atlas it came from is gone: ' + where.dir);
  for (const name of fs.readdirSync(folder)) {
    if (name === 'where.json') continue;
    const from = path.join(folder, name);
    if (name.startsWith('answers--')) {
      const to = path.join(DATA_DIR, 'question-answers', name.slice('answers--'.length));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
      say('put back ' + to);
      continue;
    }
    const why = overlay.whyNotOwn(where.dir, name);
    if (why) return die('refusing to write ' + name + ': ' + why);
    fs.copyFileSync(from, path.join(where.dir, name));
    say('put back ' + path.join(where.dir, name));
  }
  say('The atlas is as it was before that run.');
  return 0;
}

/* What a reading's own write leaves behind when a question goes, and nothing
   else: the wording, the kinds, the columns it was read from and its noun go
   from the layer; its number joins the ones never to be worn again; its two
   columns (the answer and the words under it) go from every place. */
function retireOnDisk({ dir, slug, piece, cols }) {
  for (const half of piece.halves) {
    const stanza = JSON.parse(JSON.stringify(half.layer));
    const drop = (o) => {
      if (!o || typeof o !== 'object') return o;
      for (const c of cols) delete o[c];
      return Object.keys(o).length ? o : undefined;
    };
    stanza.keyLabels = drop(stanza.keyLabels);
    stanza.keyKinds = drop(stanza.keyKinds);
    stanza.keyColumns = drop(stanza.keyColumns);
    stanza.keyNouns = drop(stanza.keyNouns);
    stanza.retiredKeys = [...new Set([...(Array.isArray(stanza.retiredKeys) ? stanza.retiredKeys : []), ...cols])]
      .filter((c) => RULES.isQuestionColumn(String(c))).slice(0, 100);
    if (Array.isArray(stanza.hiddenKeys)) stanza.hiddenKeys = stanza.hiddenKeys.filter((c) => !cols.includes(c));
    const gj = JSON.parse(JSON.stringify(half.geojson));
    for (const f of gj.features || []) {
      if (!f || !f.properties) continue;
      for (const c of cols) { delete f.properties[c]; delete f.properties[c + '_why']; }
    }
    const rowsNow = (gj.features || []).map((f) => (f && f.properties) || {});
    if (Array.isArray(stanza.schema)) stanza.schema = RULES.schemaFor(rowsNow);
    // the fingerprint ingest writes, so the page asks for the places afresh (?v=)
    if (stanza.contentHash) stanza.contentHash = overlay.hashRows(rowsNow);
    overlay.putLayer(dir, stanza, half.layer.source, gj);
    /* And the copy of the answers kept beside the reading list, left exactly
       as a reading's own retirement leaves it: without this the question comes
       back the next time the layer is put back or read (questions-queue.js
       withoutRetired, api/apps/atlas.js restoreAnswers). */
    const kf = answersFileFor(slug, half.layer.id);
    const kept = readJSON(kf);
    if (kept) {
      const lean = QUEUE.withoutRetired(kept, cols);
      fs.writeFileSync(kf + '.tmp', JSON.stringify(lean));
      fs.renameSync(kf + '.tmp', kf);
    }
    half.layer = stanza;
    half.geojson = gj;
  }
  /* Everything that named those columns by number lets go of them — the
     owner's settings, the story's sentences, Explore's buttons, the hidden
     keys (atlas/reading-rules.js dropRetiredKeys). Read again from disk,
     because the stanzas have just been written. */
  const local = overlay.readLocal(dir);
  if (local && RULES.dropRetiredKeys(local, piece.halves.map((h) => h.layer.id), cols)) {
    overlay.keepHistory(dir);
    overlay.writeLocal(dir, local);
    return true;
  }
  return false;
}

/* ---------------- saying it in plain words ---------------- */

function sayQuestion(r, notes) {
  say('  WOULD RETIRE  ' + quoted(r.question) + '  (' + r.col + ')');
  say('      why: ' + r.why);
  const m = (notes || []).find((n) => n.question === r.question && n.fails);
  if (m) {
    say('      counted: ' + m.measured.leftCount + ' of the ' + m.measured.filled +
      ' places that hold a list have no answer; about ' + m.measured.need + ' more answers would reach them, ' +
      'and the key has room for ' + m.measured.room);
    say('      shown to the model: ' + m.measured.things.slice(0, 8).map((t) => t.thing).join(', ') +
      (m.measured.things.length > 8 ? ' …' : '') + ' — it said ' + (m.about ? 'yes, these are what the question is about' : 'no'));
  }
}

/* ---------------- the run ---------------- */

async function main(argv) {
  const args = argv.slice(2);
  const flag = (name) => args.includes(name);
  const value = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : ''; };
  if (flag('--help') || flag('-h')) {
    say(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 44)
      .map((l) => l.replace(/^ \* ?/, '')).join('\n'));
    return 0;
  }
  const putBack = value('--restore');
  const apply = flag('--apply');
  /* Whoever writes these files owns them afterwards. The app runs as the
     account that owns the data folder; a run as root (the usual way in over
     ssh) would leave the manifest, the places and the kept answers owned by
     root, and the app could then no longer save an owner's change to that
     atlas. So a run that writes must be the data folder's own account:
       sudo -u <owner> node deploy/check-settled-questions.mjs --apply
     A dry run writes nothing and may be run by anyone who can read. */
  if (apply || putBack) {
    const me = typeof process.getuid === 'function' ? process.getuid() : null;
    let owner = null;
    try { owner = fs.statSync(DATA_DIR).uid; } catch { /* no data folder: the run below says so */ }
    if (me !== null && owner !== null && me !== owner) {
      die('Not run: this would write files as a different account (uid ' + me + ') from the one that owns the atlas data (uid ' + owner + '),\n' +
        'and the app could then no longer save changes to those atlases.\n' +
        'Run it as the owner of ' + DATA_DIR + ', for example:  sudo -u <owner> node deploy/check-settled-questions.mjs ' + args.join(' '));
    }
  }
  if (putBack) return restore(path.resolve(putBack));
  const only = value('--only');
  const jsonTo = value('--json');
  const stub = value('--stub');
  if (stub && !['yes', 'no', 'unreachable'].includes(stub)) die('--stub takes yes, no or unreachable');
  if (only && refused(only)) die('that atlas is never touched');
  const roots = [];
  args.forEach((a, i) => { if (a === '--root' && args[i + 1]) roots.push(path.resolve(args[i + 1])); });
  const { found, skipped } = atlasesIn(roots.length ? roots : DEFAULT_ROOTS, only);
  if (only && !found.length) die('no atlas called ' + only + ' in ' + (roots.length ? roots : DEFAULT_ROOTS).join(' or '));

  const { callJSON, state, newAtlas } = await makeCaller(stub);
  const busy = building();
  const report = { ranAt: new Date().toISOString(), apply, model: { flash: state.flash, lite: state.lite },
    atlases: [], skipped, retired: 0, wouldRetire: 0 };

  say(apply ? 'Taking the questions the rules refuse off the map.' : 'A dry run: nothing is written.');
  say('Looking at ' + found.length + ' atlas' + (found.length === 1 ? '' : 'es') + '.');
  for (const { slug, dir } of found) {
    if (busy.has(slug)) {
      say('');
      say(slug + ' — being built right now; left alone');
      report.atlases.push({ slug, skipped: 'being built right now' });
      report.skipped.push({ slug, why: 'being built right now' });
      continue;
    }
    newAtlas();
    /* Nothing is read or written through a link. An atlas whose folder or
       settings file is one, or points outside itself, is left alone and said
       so — a link into somebody else's folder has taken files away before. */
    const linked = overlay.whyNotOwn(dir, 'manifest.local.json');
    if (linked) {
      say('');
      say(slug + ' — left alone: ' + linked);
      report.atlases.push({ slug, skipped: linked });
      report.skipped.push({ slug, why: linked });
      continue;
    }
    const title = (readJSON(path.join(dir, 'manifest.json')) || {}).title || slug;
    const { pieces, trouble } = layersWithQuestions(dir);
    for (const t of trouble) { say(''); say(slug + ' · ' + t.label + ' — left alone: ' + t.why); }
    if (trouble.length) report.skipped.push(...trouble.map((t) => ({ slug, layer: t.id, why: t.why })));
    if (!pieces.length) continue;
    const mine = { slug, layers: [] };
    say('');
    say(slug + '  (' + pieces.length + ' layer' + (pieces.length === 1 ? '' : 's') + ' with settled questions)');
    for (const piece of pieces) {
      let got = null;
      try {
        got = await checkLayer({ dir, slug, title, piece, callJSON,
          models: { flash: state.flash, flashLite: state.lite } });
      } catch (e) {
        say('  ' + (piece.carrying.label || piece.carrying.id) + ' — could not be looked at: ' + (e && e.message));
        mine.layers.push({ id: piece.carrying.id, trouble: (e && e.message) || 'unknown' });
        continue;
      }
      if (!got) continue;
      say('  ' + got.label + '  (' + got.places + ' places)');
      for (const k of got.kept) {
        say('  kept          ' + quoted(k.question) + '  (' + k.col + ')' +
          (k.gaveUp.length ? ' — at its next reading it lets go of ' + k.gaveUp.join(', ') : ''));
      }
      for (const r of got.retire) sayQuestion(r, got.notes);
      const rested = got.notes.filter((n) => n.asked);
      for (const n of rested) {
        say('  rested on the model: ' + quoted(n.question) + ' — the counting failed, and the model said ' +
          (n.about ? 'these left-out things ARE what it is about' : 'they are about something else, so it stands'));
      }
      if (!apply) {
        for (const w of got.wouldAsk) {
          say('  would now be asked as written: ' + w.column + ' — ' +
            w.answers.map((a) => a.name + ' ' + a.places).join(', ') +
            ' (reaches ' + w.reached + ' of ' + w.places + ' places)');
        }
        for (const h of got.keysNowHidden) {
          say('  no longer a key of its own: ' + h.column + ' — ' + quoted(h.question) + ' is that column');
        }
      }
      const cols = got.retire.map((r) => r.col);
      if (apply && cols.length) {
        const bad = piece.halves.map((h) => overlay.whyNotOwn(dir, h.layer.source)).find(Boolean);
        if (bad) {
          say('  left alone: ' + bad);
          report.skipped.push({ slug, layer: piece.carrying.id, why: bad });
          continue;
        }
        const folder = backup(dir, slug, piece);
        say('  copied first to ' + folder);
        say('  to undo: node deploy/check-settled-questions.mjs --restore ' + folder);
        const settingsToo = retireOnDisk({ dir, slug, piece, cols });
        say('  written: ' + cols.join(', ') + ' off the map' + (settingsToo ? ', and the settings that named them' : ''));
        report.retired += cols.length;
      }
      report.wouldRetire += cols.length;
      mine.layers.push({ id: piece.carrying.id, label: got.label, places: got.places,
        retire: got.retire, kept: got.kept, wouldAsk: got.wouldAsk, keysNowHidden: got.keysNowHidden,
        rested: rested.map((n) => ({ question: n.question, about: n.about, measured: n.measured })) });
    }
    if (mine.layers.length) report.atlases.push(mine);
  }

  say('');
  if (state.failed && !state.reached) {
    say('The model could not be reached (' + state.failed + ' call' + (state.failed === 1 ? '' : 's') +
      ' failed), so no question was taken off the map on its word.');
  }
  say(state.calls ? ('The model was asked ' + state.calls + ' time' + (state.calls === 1 ? '' : 's') + '.')
    : 'The model was not asked anything: no question failed a counting test.');
  say(apply ? (report.retired + ' question' + (report.retired === 1 ? '' : 's') + ' taken off the map.')
    : (report.wouldRetire + ' question' + (report.wouldRetire === 1 ? '' : 's') + ' would be taken off the map. Run again with --apply to do it.'));
  report.model.calls = state.calls;
  report.model.failed = state.failed;
  if (jsonTo) { fs.writeFileSync(jsonTo, JSON.stringify(report, null, 1)); say('Written to ' + jsonTo); }
  return 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main(process.argv).then((code) => process.exit(code)).catch((e) => die(e && e.stack ? e.stack : String(e)));

export { atlasesIn, layersWithQuestions, checkLayer, retireOnDisk, backup, main };
