// Crate engine: batches, records, matching, adding to Discogs, undo and edits.

import * as db from './store.js';
import * as api from './discogs.js';
import { uid, normBarcode, normCode, splitTitle, lsGet, lsSet, sleep } from './util.js';

export const MEDIA_GRADES = ['M', 'NM', 'VG+', 'VG', 'G+', 'G', 'F', 'P'];
export const SLEEVE_GRADES = [...MEDIA_GRADES, 'Generic', 'No cover'];
export const DEFAULT_FOLDERS = ['Moose', 'Aubrey', 'Shared'];

const FALLBACK_VALUES = {
  M: 'Mint (M)',
  NM: 'Near Mint (NM or M-)',
  'VG+': 'Very Good Plus (VG+)',
  VG: 'Very Good (VG)',
  'G+': 'Good Plus (G+)',
  G: 'Good (G)',
  F: 'Fair (F)',
  P: 'Poor (P)',
  Generic: 'Generic',
  'No cover': 'No Cover',
};

const SETTINGS_KEY = 'crate.settings';
const META_KEY = 'crate.meta';

export const S = {
  batches: [],
  records: [],
  owned: {},
  ownedSyncedAt: 0,
  syncing: false,
  connecting: false,
  connectError: '',
  settings: {
    autoAdd: true,
    media: 'VG+',
    sleeve: 'VG+',
    folderId: null,
    firstAddConfirmed: false,
    batchCounter: 0,
    ...lsGet(SETTINGS_KEY, {}),
  },
  meta: { username: '', folders: [], fields: null, ...lsGet(META_KEY, {}) },
};

const listeners = new Set();
export const on = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
let emitQueued = false;
export function emit() {
  if (emitQueued) return;
  emitQueued = true;
  queueMicrotask(() => {
    emitQueued = false;
    listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
  });
}

const errorListeners = new Set();
export const onError = (fn) => errorListeners.add(fn);
const reportError = (msg) => errorListeners.forEach((fn) => fn(msg));

export const saveSettings = () => lsSet(SETTINGS_KEY, S.settings);
const saveMeta = () => lsSet(META_KEY, S.meta);
// Records deleted while a lookup was in flight must not be written back.
const saveRecord = (r) => (S.records.includes(r) ? db.put('records', r).catch(() => {}) : Promise.resolve());
const saveBatch = (b) => db.put('batches', b).catch(() => {});
const saveOwned = () => db.cacheSet('owned', { map: S.owned, at: S.ownedSyncedAt });

export const isReady = () => api.hasToken() && !!S.meta.username && S.meta.folders.length > 0;
export const folderName = (id) => S.meta.folders.find((f) => String(f.id) === String(id))?.name || 'Folder';

// ---------- startup ----------

export async function init() {
  const [batches, records, owned] = await Promise.all([
    db.all('batches').catch(() => []),
    db.all('records').catch(() => []),
    db.cacheGet('owned'),
  ]);
  S.batches = batches.sort((a, b) => a.createdAt - b.createdAt);
  S.records = records;
  for (const r of S.records) {
    // An add that never finished (app closed mid request) goes back to Review.
    if (r.status === 'adding' || r.status === 'staged') {
      r.status = r.parkedAt ? 'parked' : 'review';
      saveRecord(r);
    }
    // Photo results that were still being matched when the app closed.
    if (r.photo?.searching) photoQueue.push(r);
  }
  if (owned) {
    S.owned = owned.map || {};
    S.ownedSyncedAt = owned.at || 0;
  }
  emit();
  if (api.hasToken()) connect().catch(() => {});
  pump();
  pumpPhotos();
}

export async function connect() {
  if (!api.hasToken()) return;
  S.connecting = true;
  S.connectError = '';
  emit();
  try {
    const me = await api.identity();
    if (S.meta.username && S.meta.username !== me.username) {
      S.owned = {};
      S.ownedSyncedAt = 0;
    }
    S.meta.username = me.username;
    await refreshFolders();
    for (const name of DEFAULT_FOLDERS) {
      if (!S.meta.folders.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
        await api.createFolder(S.meta.username, name);
      }
    }
    await refreshFolders();
    const fr = await api.fields(S.meta.username);
    const list = fr.fields || [];
    const pick = (name) => {
      const f = list.find((x) => x.name.toLowerCase() === name);
      return f ? { id: f.id, options: f.options || [] } : null;
    };
    S.meta.fields = { media: pick('media condition'), sleeve: pick('sleeve condition') };
    if (!S.settings.folderId || !S.meta.folders.some((f) => String(f.id) === String(S.settings.folderId))) {
      S.settings.folderId = S.meta.folders.find((f) => f.name === 'Moose')?.id ?? S.meta.folders[0]?.id ?? null;
      saveSettings();
    }
    saveMeta();
    if (!S.ownedSyncedAt) syncOwned();
  } catch (e) {
    S.connectError = e.message;
    throw e;
  } finally {
    S.connecting = false;
    emit();
    pump();
  }
}

async function refreshFolders() {
  const res = await api.folders(S.meta.username);
  S.meta.folders = (res.folders || []).filter((f) => f.id !== 0).map((f) => ({ id: f.id, name: f.name, count: f.count }));
  saveMeta();
}

export async function createFolder(name) {
  const n = String(name).trim();
  if (!n) return null;
  const existing = S.meta.folders.find((f) => f.name.toLowerCase() === n.toLowerCase());
  if (existing) return existing;
  const f = await api.createFolder(S.meta.username, n);
  await refreshFolders();
  emit();
  return S.meta.folders.find((x) => x.id === f.id) || null;
}

// Local index of release IDs already in the collection, for instant DOUBLE checks.
export async function syncOwned() {
  if (S.syncing || !S.meta.username) return;
  S.syncing = true;
  emit();
  try {
    const map = {};
    let page = 1;
    let pages = 1;
    do {
      const res = await api.collectionPage(S.meta.username, page);
      for (const r of res.releases || []) map[r.id] = (map[r.id] || 0) + 1;
      pages = res.pagination?.pages || 1;
      page++;
    } while (page <= pages);
    S.owned = map;
    S.ownedSyncedAt = Date.now();
    saveOwned();
  } catch (e) {
    reportError(e.message);
  } finally {
    S.syncing = false;
    emit();
  }
}

export const ownedCount = () => Object.values(S.owned).reduce((a, b) => a + b, 0);
export const isOwned = (rid) => (S.owned[rid] || 0) > 0;

// ---------- batches and scans ----------

export function newBatch() {
  // Next number is one above the highest batch that still exists, so deleting
  // the latest batch frees its number and clearing everything starts at 1 again.
  const n = S.batches.reduce((m, b) => Math.max(m, b.n || 0), 0) + 1;
  const b = { id: uid(), n, createdAt: Date.now() };
  S.batches.push(b);
  saveBatch(b);
  emit();
  return b;
}

const nextOrder = () => S.records.reduce((m, r) => Math.max(m, r.order || 0), 0) + 1;

export function addScan(batch, code) {
  const r = { id: uid(), batchId: batch.id, barcode: code, scannedAt: Date.now(), order: nextOrder(), status: 'matching', candidates: [], rev: 0 };
  S.records.push(r);
  saveRecord(r);
  emit();
  pump();
  return r;
}

export function addNoBarcode(batch) {
  const r = { id: uid(), batchId: batch.id, barcode: null, noBarcode: true, scannedAt: Date.now(), order: nextOrder(), status: 'nomatch', candidates: [], rev: 0 };
  S.records.push(r);
  saveRecord(r);
  emit();
  return r;
}

export const batchRecords = (bid) => S.records.filter((r) => r.batchId === bid);
export const batchById = (bid) => S.batches.find((b) => b.id === bid);

export function reviewQueue(batchId) {
  return S.records
    .filter((r) => (r.status === 'review' || r.status === 'nomatch') && (!batchId || r.batchId === batchId))
    .sort((a, b) => a.order - b.order);
}

// Skip parks a record in Needs review: out of the queue, never sent to Discogs
// until you add it from there.
export function skip(r) {
  r.prevStatus = r.status;
  r.status = 'parked';
  r.parkedAt = Date.now();
  saveRecord(r);
  emit();
}

export function unskip(r) {
  if (r.status !== 'parked') return;
  r.status = r.prevStatus || 'review';
  delete r.parkedAt;
  delete r.prevStatus;
  saveRecord(r);
  emit();
}

// Delete a record from Crate only (it was never on Discogs, or was already removed).
export function removeRecord(r) {
  const i = S.records.indexOf(r);
  if (i >= 0) S.records.splice(i, 1);
  db.del('records', r.id).catch(() => {});
  emit();
}

export function restoreRecord(r) {
  if (!S.records.includes(r)) S.records.push(r);
  saveRecord(r);
  emit();
  if (r.status === 'matching') pump();
}

// Delete a batch and every record in it that is not on Discogs. Records already
// added stay on Discogs and in Log.
export function deleteBatch(bid) {
  const recs = batchRecords(bid);
  const onDiscogs = (r) => r.status === 'added' || r.status === 'adding' || r.status === 'staged';
  const gone = recs.filter((r) => !onDiscogs(r));
  for (const r of gone) {
    const i = S.records.indexOf(r);
    if (i >= 0) S.records.splice(i, 1);
    db.del('records', r.id).catch(() => {});
  }
  S.batches = S.batches.filter((b) => b.id !== bid);
  db.del('batches', bid).catch(() => {});
  emit();
  return { removed: gone.length, kept: recs.length - gone.length };
}

export const parkedList = () => S.records.filter((r) => r.status === 'parked').sort((a, b) => a.parkedAt - b.parkedAt);

// ---------- matching ----------

function toCandidate(res) {
  const { artist, title } = splitTitle(res.title);
  return {
    id: res.id,
    artist,
    title,
    label: (res.label || [])[0] || '',
    catno: res.catno || '',
    country: res.country || '',
    year: res.year || '',
    formats: res.format || [],
    barcodes: res.barcode || [],
    thumb: res.cover_image || res.thumb || '',
    have: res.community?.have || 0,
    uri: res.uri ? 'https://www.discogs.com' + res.uri : '',
    reasons: [],
  };
}

const isVinyl = (c) => (c.formats || []).some((f) => /vinyl|lp|12"|7"|10"/i.test(f));

function score(c) {
  let s = 0;
  if (c.reasons.includes('runout')) s += 1000;
  if (c.reasons.includes('catalog')) s += 100;
  if (c.reasons.includes('barcode')) s += 10;
  if (isVinyl(c)) s += 5;
  return s + Math.min(c.have, 99999) / 100000;
}

function rank(r) {
  r.candidates.sort((a, b) => score(b) - score(a));
  r.rev = (r.rev || 0) + 1;
}

function applyReasons(r) {
  const bc = normBarcode(r.barcode || r.photoBarcode);
  const cat = normCode(r.hint?.catno);
  for (const c of r.candidates) {
    const reasons = new Set(c.reasons.filter((x) => x === 'runout'));
    if (bc && c.barcodes.some((b) => normBarcode(b) === bc)) reasons.add('barcode');
    if (cat && String(c.catno).split(/[,;]/).some((x) => normCode(x) === cat)) reasons.add('catalog');
    c.reasons = [...reasons];
  }
}

function barcodeForms(code) {
  const forms = [code];
  if (code.length === 13 && code.startsWith('0')) forms.unshift(code.slice(1));
  return [...new Set(forms)];
}

let pumping = false;
async function pump() {
  if (pumping || !api.hasToken()) return;
  pumping = true;
  try {
    for (;;) {
      const r = S.records.filter((x) => x.status === 'matching').sort((a, b) => a.order - b.order)[0];
      if (!r) break;
      try {
        await matchRecord(r);
      } catch (e) {
        if (e.status === 401) { reportError(e.message); break; }
        if (e.status === 0) { setTimeout(pump, 20_000); break; }
        r.status = 'nomatch';
        r.matchError = e.message;
        saveRecord(r);
        emit();
      }
    }
  } finally {
    pumping = false;
  }
}

async function matchRecord(r) {
  let results = [];
  for (const form of barcodeForms(r.barcode)) {
    const res = await api.searchBarcode(form);
    results = res.results || [];
    if (results.length) break;
  }
  const seen = new Set();
  r.candidates = results.filter((x) => !seen.has(x.id) && seen.add(x.id)).map(toCandidate);
  applyReasons(r);
  rank(r);
  const exact = r.candidates.filter((c) => c.reasons.includes('barcode'));
  r.autoEligible = exact.length === 1;
  r.status = r.candidates.length ? 'review' : 'nomatch';
  saveRecord(r);
  emit();
  if (r.autoEligible) maybeAutoAdd(r);
}

function maybeAutoAdd(r) {
  if (!S.records.includes(r)) return; // deleted while it was being matched
  const s = S.settings;
  if (!s.autoAdd || !s.firstAddConfirmed || !isReady() || !s.folderId) return;
  const c = r.candidates.find((x) => x.reasons.includes('barcode'));
  if (!c) return;
  add(r, c, { media: s.media, sleeve: s.sleeve, folderId: s.folderId, auto: true });
}

export function runPendingAutoAdds() {
  for (const r of S.records.filter((x) => x.status === 'review' && x.autoEligible).sort((a, b) => a.order - b.order)) maybeAutoAdd(r);
}

export const pendingAutoCount = () => S.records.filter((x) => x.status === 'review' && x.autoEligible).length;

export function setHint(r, hint) {
  r.hint = { ...(r.hint || {}), ...hint };
  applyReasons(r);
  rank(r);
  saveRecord(r);
  emit();
}

// Manual search from the "None of these?" card.
async function textSearch(q) {
  const [byText, byCat] = await Promise.all([api.search(q), api.searchCatno(q).catch(() => ({ results: [] }))]);
  const seen = new Set();
  const merged = [...(byCat.results || []), ...(byText.results || [])].filter((x) => !seen.has(x.id) && seen.add(x.id));
  return { candidates: merged.map(toCandidate), catHit: !!byCat.results?.length };
}

// Manual search from the "None of these?" card.
// Returns { searched, checked, matched } so the UI can say what happened.
export async function manualSearch(r, { query, runout }, onProgress = () => {}) {
  const q = String(query || '').trim();
  const ro = String(runout || '').trim();
  const out = { searched: false, checked: 0, matched: 0 };
  r.hint = { ...(r.hint || {}), runout: ro };
  if (q) {
    onProgress('Searching Discogs…');
    const res = await textSearch(q);
    r.candidates = res.candidates;
    r.hint.query = q;
    if (res.catHit) r.hint.catno = r.hint.catno || q;
    out.searched = true;
  } else if (ro && !r.candidates.length) {
    // Nothing to check yet: let Discogs search the runout text itself.
    onProgress('Searching Discogs for that runout…');
    r.candidates = (await textSearch(ro)).candidates;
    out.searched = true;
  }
  applyReasons(r);
  if (normCode(ro).length >= 3) {
    const res = await checkRunouts(r, onProgress);
    out.checked = res.checked;
    out.matched = res.matched;
  } else {
    for (const c of r.candidates) { c.reasons = c.reasons.filter((x) => x !== 'runout'); c.runoutHit = ''; }
  }
  rank(r);
  r.hint.lastResult = out;
  if (r.candidates.length && r.status === 'nomatch') r.status = 'review';
  saveRecord(r);
  emit();
  return out;
}

const relMem = new Map();
export async function releaseDetails(id) {
  if (relMem.has(id)) return relMem.get(id);
  let rel = await db.cacheGet('rel:' + id);
  if (!rel) {
    const full = await api.release(id);
    rel = {
      id: full.id,
      title: full.title,
      artists: (full.artists || []).map((a) => a.name.replace(/\s*\(\d+\)$/, '')).join(', '),
      labels: (full.labels || []).map((l) => ({ name: l.name.replace(/\s*\(\d+\)$/, ''), catno: l.catno })),
      country: full.country || '',
      released: full.released_formatted || full.released || String(full.year || ''),
      formats: (full.formats || []).map((f) => [f.qty && f.qty !== '1' ? `${f.qty} x` : '', f.name, ...(f.descriptions || []), f.text || ''].filter(Boolean).join(', ')),
      identifiers: (full.identifiers || []).map((i) => ({ type: i.type, value: i.value, description: i.description || '' })),
      image: full.images?.[0]?.uri || full.thumb || '',
      uri: full.uri || '',
    };
    db.cacheSet('rel:' + id, rel);
  }
  relMem.set(id, rel);
  return rel;
}

export const runoutsOf = (rel) => rel.identifiers.filter((i) => /matrix|runout/i.test(i.type));

const RUNOUT_CHECK_MAX = 60;

// texts: runout strings to look for (one per side when read from photos).
async function checkRunouts(r, onProgress = () => {}, texts = [r.hint?.runout]) {
  const wanted = texts.map(normCode).filter((t) => t.length >= 3);
  const list = r.candidates.slice(0, RUNOUT_CHECK_MAX);
  let checked = 0;
  let matched = 0;
  for (const c of list) {
    onProgress(`Checking runouts ${checked + 1} of ${list.length}…`);
    try {
      const rel = await releaseDetails(c.id);
      const hit = runoutsOf(rel).find((i) => {
        const v = normCode(i.value);
        return v.length >= 3 && wanted.some((t) => v.includes(t) || t.includes(v));
      });
      c.reasons = c.reasons.filter((x) => x !== 'runout');
      c.runoutHit = hit ? hit.value : '';
      if (hit) { c.reasons.push('runout'); matched++; }
      checked++;
    } catch {}
  }
  return { checked, matched };
}

// ---------- label photos (phase 2) ----------
// The phone takes photos with the Crate Photos shortcut, the Mac reads them and
// writes results/<record id>.json to iCloud Drive, and the app imports those files.

export function requestPhotos(r) {
  r.photo = { ...(r.photo || {}), requested: Date.now() };
  saveRecord(r);
  emit();
}

export const photosWaiting = () => S.records.filter((r) => r.photo?.requested && !r.photo.processedAt && r.status !== 'added');

const str = (v) => (v == null ? '' : String(v)).trim();

// Returns { imported, unknown, same } counts. Matching runs in the background.
export function importPhotoResults(list) {
  const out = { imported: 0, unknown: 0, same: 0, failed: 0 };
  for (const j of list) {
    const r = S.records.find((x) => x.id === str(j?.id));
    if (!r) { out.unknown++; continue; }
    const at = str(j.processedAt) || 'x';
    if (r.photo?.processedAt === at) { out.same++; continue; }
    const result = {
      artist: str(j.artist), title: str(j.title), label: str(j.label), catno: str(j.catno),
      country: str(j.country), year: str(j.year), barcode: str(j.barcode).replace(/\D/g, ''),
      runout: (Array.isArray(j.runout) ? j.runout : [j.runout]).map(str).filter(Boolean),
      notes: str(j.notes),
    };
    r.photo = {
      ...(r.photo || {}), requested: r.photo?.requested || Date.now(), processedAt: at,
      thumb: /^data:image\/(jpeg|png);base64,/.test(str(j.thumb)) ? str(j.thumb) : '',
      error: str(j.error), result: j.error ? null : result, searching: !j.error && r.status !== 'added',
    };
    if (j.error) out.failed++; else out.imported++;
    saveRecord(r);
    if (r.photo.searching) photoQueue.push(r);
  }
  emit();
  pumpPhotos();
  return out;
}

const photoQueue = [];
let photoPumping = false;
async function pumpPhotos() {
  if (photoPumping || !api.hasToken()) return;
  photoPumping = true;
  try {
    while (photoQueue.length) {
      const r = photoQueue.shift();
      if (!S.records.includes(r) || r.status === 'added') continue;
      try {
        await photoSearch(r);
      } catch (e) {
        r.photo.searchError = e.message;
        if (e.status === 401) reportError(e.message);
      }
      r.photo.searching = false;
      saveRecord(r);
      emit();
    }
  } finally {
    photoPumping = false;
  }
}

export const photoSearching = (r) => !!r.photo?.searching;

async function photoSearch(r) {
  const p = r.photo.result;
  const seen = new Set();
  const merged = [];
  const take = (res) => { for (const x of res?.results || []) if (!seen.has(x.id) && seen.add(x.id)) merged.push(x); };
  // Keep the pressings already found from the barcode.
  const keep = (r.candidates || []).filter((c) => !seen.has(c.id) && seen.add(c.id));
  const bc = !r.barcode && p.barcode.length >= 8 ? p.barcode : '';
  if (bc) take(await api.searchBarcode(bc, 'high'));
  if (p.catno) take(await api.searchCatno(p.catno));
  const words = [p.artist, p.title].filter(Boolean).join(' ');
  if (words) take(await api.search(words));
  if (!merged.length && !keep.length && p.label && p.catno) take(await api.search(`${p.label} ${p.catno}`));
  if (!merged.length && !keep.length && p.runout[0]) take(await api.search(p.runout[0]));
  r.candidates = [...keep, ...merged.map(toCandidate)];
  r.hint = { ...(r.hint || {}), query: words || r.hint?.query || '', catno: p.catno || r.hint?.catno || '', runout: p.runout.join('  ') };
  if (bc && !r.barcode) r.photoBarcode = bc;
  applyReasons(r);
  const out = { searched: true, checked: 0, matched: 0 };
  if (p.runout.length) Object.assign(out, await checkRunouts(r, () => {}, p.runout));
  rank(r);
  r.hint.lastResult = out;
  if (r.candidates.length && r.status === 'nomatch') r.status = 'review';
}

// ---------- adding ----------

function gradeValue(kind, grade) {
  const field = S.meta.fields?.[kind];
  const opts = field?.options || [];
  let found;
  if (grade === 'Generic') found = opts.find((o) => /generic/i.test(o));
  else if (grade === 'No cover') found = opts.find((o) => /no cover/i.test(o));
  else {
    const re = new RegExp('\\(' + grade.replace(/[+]/g, '\\+') + '[ )]');
    found = opts.find((o) => re.test(o));
  }
  return found || FALLBACK_VALUES[grade];
}

async function writeGrades(folderId, rid, iid, media, sleeve) {
  const u = S.meta.username;
  const f = S.meta.fields || {};
  if (f.media?.id && media) await api.setField(u, folderId, rid, iid, f.media.id, gradeValue('media', media));
  if (f.sleeve?.id && sleeve) await api.setField(u, folderId, rid, iid, f.sleeve.id, gradeValue('sleeve', sleeve));
}

let chain = Promise.resolve();

export function add(r, cand, opts) {
  r.status = 'adding';
  saveRecord(r);
  emit();
  const job = chain.then(() => doAdd(r, cand, opts));
  chain = job.catch(() => {});
  return job;
}

async function doAdd(r, cand, { media, sleeve, folderId, auto, restore }) {
  const u = S.meta.username;
  try {
    let double = isOwned(cand.id);
    try {
      const inst = await api.instances(u, cand.id);
      double = (inst.releases || []).length > 0;
    } catch (e) {
      if (e.status !== 404) throw e;
    }
    const res = await api.addToFolder(u, folderId, cand.id);
    const iid = res.instance_id;
    S.owned[cand.id] = (S.owned[cand.id] || 0) + 1;
    saveOwned();
    r.status = 'added';
    r.added = {
      releaseId: cand.id, instanceId: iid, folderId, media, sleeve, double, auto: !!auto, at: Date.now(),
      artist: cand.artist, title: cand.title, label: cand.label, catno: cand.catno, year: cand.year,
      country: cand.country, thumb: cand.thumb, uri: cand.uri, gradeError: false,
    };
    saveRecord(r);
    emit();
    try {
      await writeGrades(folderId, cand.id, iid, media, sleeve);
    } catch (e) {
      r.added.gradeError = true;
      reportError('Added, but the grades did not save. Fix them in Log.');
    }
    saveRecord(r);
    emit();
    if (!auto && !S.settings.firstAddConfirmed) {
      S.settings.firstAddConfirmed = true;
      saveSettings();
      runPendingAutoAdds();
    }
    return r;
  } catch (e) {
    r.status = restore || 'review';
    saveRecord(r);
    emit();
    reportError(e.message);
    throw e;
  }
}

export async function undoAdded(r) {
  const a = r.added;
  if (!a) return;
  await api.deleteInstance(S.meta.username, a.folderId, a.releaseId, a.instanceId);
  S.owned[a.releaseId] = Math.max(0, (S.owned[a.releaseId] || 1) - 1);
  saveOwned();
  r.added = null;
  delete r.parkedAt;
  r.autoEligible = false;
  r.status = 'review';
  r.order = S.records.reduce((m, x) => Math.min(m, x.order || 0), Infinity) - 1;
  saveRecord(r);
  emit();
}

export async function editAdded(r, { media, sleeve, folderId }) {
  const a = r.added;
  const u = S.meta.username;
  if (String(folderId) !== String(a.folderId)) {
    await api.moveInstance(u, a.folderId, a.releaseId, a.instanceId, folderId);
    a.folderId = folderId;
  }
  await writeGrades(a.folderId, a.releaseId, a.instanceId, media, sleeve);
  a.media = media;
  a.sleeve = sleeve;
  a.gradeError = false;
  saveRecord(r);
  emit();
}

export const addedRecords = () => S.records.filter((r) => r.status === 'added' && r.added).sort((a, b) => b.added.at - a.added.at);

export async function clearLocalData() {
  await Promise.all([db.clear('batches'), db.clear('records')]);
  S.batches = [];
  S.records = [];
  emit();
}

export { sleep };
