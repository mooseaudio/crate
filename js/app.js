import { $, $$, esc, clean, fmtDateTime, fmtNum, haptic, normCode } from './util.js';
import * as api from './discogs.js';
import * as eng from './engine.js';
import { Scanner, getDetector } from './scan.js';

const S = eng.S;
const APP_VERSION = '15';
const SHORTCUT_NAME = 'Crate Photos';

// ---------- icons ----------
const svg = (d, extra = '') =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
const ICON = {
  scan: svg('<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M7 9v6M10 9v6M13 9v6M16.5 9v6"/>'),
  inbox: svg('<path d="M4 13l2.5-7.5A2 2 0 0 1 8.4 4h7.2a2 2 0 0 1 1.9 1.5L20 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M4 13h4.5l1 2h5l1-2H20"/>'),
  review: svg('<rect x="6" y="3.5" width="12" height="17" rx="3"/><path d="M3 7v10M21 7v10"/>'),
  log: svg('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.2"/><path d="M12 3.5v3"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  camera: svg('<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.3-2h5.2l1.3 2h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.5"/>'),
  trash: svg('<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 12.5a1.5 1.5 0 0 0 1.5 1.4h6a1.5 1.5 0 0 0 1.5-1.4l1-12.5M10 11v6M14 11v6"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  prev: svg('<path d="M15 5l-7 7 7 7"/>'),
  next: svg('<path d="M9 5l7 7-7 7"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>'),
};

const BADGE = { runout: 'Runout match', catalog: 'Catalog match', barcode: 'Barcode match' };

// ---------- ui state ----------
const ui = {
  tab: 'scan',
  reviewBatch: null,
  reviewMode: 'queue',
  parkedIdx: 0,
  active: 0,
  reviewKey: '',
  logQuery: '',
  logFilter: 'all',
  scanning: false,
  batch: null,
  staged: null,
};

// ---------- theme ----------
const themeBtn = $('#themeBtn');
const mq = matchMedia('(prefers-color-scheme: dark)');
function storedTheme() {
  try { return localStorage.getItem('crate.theme'); } catch { return null; }
}
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  $('meta[name="theme-color"]').setAttribute('content', t === 'dark' ? '#2A1209' : '#FFC48F');
  themeBtn.innerHTML = t === 'dark' ? ICON.sun : ICON.moon;
  themeBtn.setAttribute('aria-label', t === 'dark' ? 'Switch to light' : 'Switch to dark');
}
applyTheme(storedTheme() || (mq.matches ? 'dark' : 'light'));
mq.addEventListener?.('change', (e) => { if (!storedTheme()) applyTheme(e.matches ? 'dark' : 'light'); });
themeBtn.onclick = () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('crate.theme', t); } catch {}
  applyTheme(t);
};
$('#settingsBtn').innerHTML = ICON.gear;
$('#settingsBtn').onclick = openSettings;

// ---------- tabs ----------
const TABS = [
  ['scan', 'Scan'],
  ['inbox', 'Inbox'],
  ['review', 'Review'],
  ['log', 'Log'],
];
$('#tabbar').innerHTML = TABS.map(
  ([k, label]) => `<button class="tab" data-tab="${k}">${ICON[k]}<span>${label}</span><i class="tab-count" data-count="${k}"></i></button>`
).join('');
$$('#tabbar .tab').forEach((b) => (b.onclick = () => go(b.dataset.tab)));

function go(tab, opts = {}) {
  if (ui.tab === 'scan' && tab !== 'scan') stopScanning();
  ui.tab = tab;
  if ('batch' in opts) ui.reviewBatch = opts.batch;
  if ('mode' in opts) ui.reviewMode = opts.mode;
  $$('.view').forEach((v) => (v.hidden = v.dataset.view !== tab));
  $$('#tabbar .tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  if (tab === 'review') ui.reviewKey = '';
  render();
  window.scrollTo(0, 0);
}

// ---------- toasts ----------
let toastTimer;
function toast(text, { action, duration = 3200, sub } = {}) {
  const root = $('#toast-root');
  clearTimeout(toastTimer);
  root.innerHTML = `<div class="toast">
      <div class="toast-text"><div>${esc(clean(text))}</div>${sub ? `<div class="toast-sub">${esc(sub)}</div>` : ''}</div>
      ${action ? `<button class="toast-btn">${esc(action.label)}</button>` : ''}
      ${action ? `<div class="toast-bar" style="animation-duration:${duration}ms"></div>` : ''}
    </div>`;
  const el = root.firstElementChild;
  requestAnimationFrame(() => el.classList.add('show'));
  if (action) el.querySelector('.toast-btn').onclick = () => { action.fn(); hideToast(); };
  toastTimer = setTimeout(hideToast, duration);
  swipeToDismiss(el);
}

// Drag a toast down to get it out of the way. Hiding it does not cancel
// anything: a pending add still goes through when its 5 seconds are up.
function swipeToDismiss(el) {
  let startY = null, dy = 0, t0 = 0, id = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.toast-btn')) return;
    startY = e.clientY; dy = 0; t0 = performance.now(); id = e.pointerId;
    el.setPointerCapture?.(id);
    el.classList.add('dragging');
  });
  el.addEventListener('pointermove', (e) => {
    if (startY == null || e.pointerId !== id) return;
    dy = Math.max(0, e.clientY - startY);
    el.style.transform = `translateY(${dy}px)`;
    el.style.opacity = String(Math.max(0.2, 1 - dy / 160));
  });
  const end = (e) => {
    if (startY == null || e.pointerId !== id) return;
    startY = null;
    el.classList.remove('dragging');
    const fast = dy / Math.max(1, performance.now() - t0) > 0.5;
    if (dy > 40 || (fast && dy > 12)) {
      clearTimeout(toastTimer);
      el.style.transform = 'translateY(140%)';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 220);
    } else {
      el.style.transform = '';
      el.style.opacity = '';
    }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
function hideToast() {
  const el = $('#toast-root').firstElementChild;
  if (!el) return;
  el.classList.remove('show');
  setTimeout(() => el.remove(), 250);
}
eng.onError((msg) => toast(msg, { duration: 4500 }));

// ---------- sheets ----------
function openSheet(title, body, { onClose } = {}) {
  const root = $('#sheet-root');
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-backdrop"></div>
    <div class="sheet" role="dialog" aria-label="${esc(title)}">
      <div class="grabber"></div>
      <div class="sheet-head"><h2>${esc(title)}</h2><button class="icon-btn sheet-close" aria-label="Close">${ICON.close}</button></div>
      <div class="sheet-body"></div>
    </div>`;
  const bodyEl = wrap.querySelector('.sheet-body');
  if (typeof body === 'string') bodyEl.innerHTML = body;
  else bodyEl.append(body);
  root.append(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    wrap.classList.remove('open');
    setTimeout(() => wrap.remove(), 280);
    onClose?.();
  };
  wrap.querySelector('.sheet-backdrop').onclick = close;
  wrap.querySelector('.sheet-close').onclick = close;
  dragToClose(wrap, close);
  return { el: bodyEl, close };
}

// Drag the grab bar (or the title row) down to close a sheet.
function dragToClose(wrap, close) {
  const sheet = wrap.querySelector('.sheet');
  const backdrop = wrap.querySelector('.sheet-backdrop');
  let startY = null, dy = 0, t0 = 0, id = null;
  const handles = [wrap.querySelector('.grabber'), wrap.querySelector('.sheet-head')];
  for (const h of handles) {
    h.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      startY = e.clientY; dy = 0; t0 = performance.now(); id = e.pointerId;
      h.setPointerCapture?.(id);
      sheet.classList.add('dragging');
    });
    h.addEventListener('pointermove', (e) => {
      if (startY == null || e.pointerId !== id) return;
      dy = Math.max(0, e.clientY - startY);
      sheet.style.transform = `translate(-50%, ${dy}px)`;
      backdrop.style.opacity = String(Math.max(0, 1 - dy / 400));
    });
    const end = (e) => {
      if (startY == null || e.pointerId !== id) return;
      startY = null;
      sheet.classList.remove('dragging');
      const fast = dy / Math.max(1, performance.now() - t0) > 0.6;
      sheet.style.transform = '';
      backdrop.style.opacity = '';
      if (dy > 90 || (fast && dy > 20)) close();
    };
    h.addEventListener('pointerup', end);
    h.addEventListener('pointercancel', end);
  }
}

function pickGrade(kind, current, cb) {
  const list = kind === 'media' ? eng.MEDIA_GRADES : eng.SLEEVE_GRADES;
  const body = document.createElement('div');
  body.className = 'option-grid';
  body.innerHTML = list
    .map((g) => `<button class="option ${g === current ? 'selected' : ''}" data-v="${esc(g)}">${esc(g)}</button>`)
    .join('');
  const sh = openSheet(kind === 'media' ? 'Media condition' : 'Sleeve condition', body);
  body.onclick = (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    cb(b.dataset.v);
    sh.close();
  };
}

function pickFolder(current, cb) {
  const body = document.createElement('div');
  const draw = () => {
    body.innerHTML = `<div class="option-list">
        ${S.meta.folders
          .map((f) => `<button class="option wide ${String(f.id) === String(current) ? 'selected' : ''}" data-id="${f.id}"><span>${esc(f.name)}</span><span class="muted">${fmtNum(f.count || 0)}</span></button>`)
          .join('')}
      </div>
      <form class="new-folder">
        <input name="name" placeholder="New folder name" autocomplete="off" enterkeyhint="done">
        <button class="btn primary" type="submit">${ICON.plus}<span>New folder</span></button>
      </form>`;
    if (!S.meta.folders.length) body.querySelector('.option-list').innerHTML = `<p class="muted">Connect Discogs in Settings to load your folders.</p>`;
  };
  draw();
  const sh = openSheet('Folder', body);
  body.onclick = (e) => {
    const b = e.target.closest('[data-id]');
    if (!b) return;
    cb(b.dataset.id);
    sh.close();
  };
  body.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = body.querySelector('input[name=name]');
    const name = input.value.trim();
    if (!name) return input.focus();
    try {
      const f = await eng.createFolder(name);
      if (f) { cb(String(f.id)); sh.close(); toast(`Folder ${f.name} is ready`); }
    } catch (err) {
      toast(err.message);
    }
  });
}

function confirmSheet(title, text, yes, no = 'Not yet') {
  return new Promise((resolve) => {
    const body = document.createElement('div');
    body.innerHTML = `<p class="sheet-text">${text}</p>
      <div class="row"><button class="btn glass grow" data-no>${esc(no)}</button><button class="btn primary grow" data-yes>${esc(yes)}</button></div>`;
    let answered = false;
    const sh = openSheet(title, body, { onClose: () => { if (!answered) resolve(false); } });
    body.querySelector('[data-yes]').onclick = () => { answered = true; resolve(true); sh.close(); };
    body.querySelector('[data-no]').onclick = () => { answered = true; resolve(false); sh.close(); };
  });
}

function choiceSheet(title, text, choices) {
  return new Promise((resolve) => {
    const body = document.createElement('div');
    body.innerHTML = `<p class="sheet-text">${text}</p>
      <div class="stack">${choices.map((c) => `<button class="btn ${c.primary ? 'primary' : c.danger ? 'danger' : 'glass'} block" data-k="${esc(c.key)}">${esc(c.label)}</button>`).join('')}</div>`;
    let answered = false;
    const sh = openSheet(title, body, { onClose: () => { if (!answered) resolve(null); } });
    body.onclick = (e) => {
      const b = e.target.closest('[data-k]');
      if (!b) return;
      answered = true;
      resolve(b.dataset.k);
      sh.close();
    };
  });
}

// ---------- shared bits ----------
function connectBanner() {
  if (api.hasToken() && S.meta.username) return '';
  if (api.hasToken() && S.connecting) return `<div class="banner glass">Connecting to Discogs…</div>`;
  if (api.hasToken() && S.connectError) return `<div class="banner glass warn">${esc(clean(S.connectError))} <button class="link" data-open-settings>Settings</button></div>`;
  return `<div class="banner glass">Connect your Discogs account to match and add records. <button class="link" data-open-settings>Open Settings</button></div>`;
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-open-settings]')) openSettings();
});

function counts(records) {
  const c = { total: records.length, added: 0, review: 0, nomatch: 0, matching: 0, parked: 0 };
  for (const r of records) {
    if (r.status === 'added') c.added++;
    else if (r.status === 'parked') c.parked++;
    else if (r.status === 'review') c.review++;
    else if (r.status === 'nomatch') c.nomatch++;
    else if (r.status === 'matching' || r.status === 'adding' || r.status === 'staged') c.matching++;
  }
  return c;
}

const batchTitle = (b) => (b ? `Batch ${b.n}` : 'Batch');

function updateTabCounts() {
  const n = eng.reviewQueue().length;
  const el = $('[data-count="review"]');
  el.textContent = n ? (n > 99 ? '99+' : n) : '';
  el.classList.toggle('on', n > 0);
}

// ---------- render loop ----------
let renderQueued = false;
function render() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    updateTabCounts();
    if (ui.tab === 'scan') renderScan();
    else if (ui.tab === 'inbox') renderInbox();
    else if (ui.tab === 'review') renderReview();
    else if (ui.tab === 'log') renderLog();
  });
}
eng.on(render);

// ---------- Scan ----------
let scanner;
function renderScan() {
  const view = $('#view-scan');
  if (!view.dataset.built) {
    view.dataset.built = '1';
    view.innerHTML = `
      <div class="scan-banner"></div>
      <div class="scan-stage">
        <video id="scanVideo" playsinline muted autoplay></video>
        <div class="scan-idle">${ICON.camera}<span>Camera is off</span></div>
        <div class="scan-guide"><i></i></div>
        <div class="scan-tag"></div>
      </div>
      <div class="scan-status muted small" id="scanStatus"></div>
      <div class="scan-counter">
        <div class="big-num" id="scanCount">0</div>
        <div class="muted" id="scanCountLabel">records this batch</div>
      </div>
      <div class="row">
        <button class="btn primary grow" id="scanToggle">Start scanning</button>
        <button class="btn glass" id="noBarcodeBtn">No barcode</button>
      </div>
      <div class="section-label">Last hits</div>
      <div class="hits" id="scanHits"></div>`;
    $('#scanToggle').onclick = () => (ui.scanning ? stopScanning() : startScanning());
    $('#noBarcodeBtn').onclick = () => {
      ui.batch ||= eng.newBatch();
      eng.addNoBarcode(ui.batch);
      haptic();
      toast('Saved for Review with no barcode');
    };
    scanner = new Scanner($('#scanVideo'), onHit, showScanStatus);
    getDetector().catch((e) => showScanStatus({ engine: '', frames: 0, error: 'Barcode reader failed to load: ' + (e?.message || e) }));
  }
  $('.scan-banner', view).innerHTML = connectBanner();
  view.classList.toggle('live', ui.scanning);
  $('#scanToggle').textContent = ui.scanning ? 'Stop' : ui.batch ? 'Resume scanning' : 'Start scanning';
  const recs = ui.batch ? eng.batchRecords(ui.batch.id) : [];
  $('#scanCount').textContent = fmtNum(recs.length);
  $('#scanCountLabel').textContent = recs.length === 1 ? 'record this batch' : 'records this batch';
  $('.scan-tag', view).textContent = ui.batch ? `${batchTitle(ui.batch)} · ${fmtDateTime(ui.batch.createdAt)}` : 'New batch starts on first hit';
  const hits = recs.slice(-6).reverse();
  $('#scanHits').innerHTML = hits.length
    ? hits.map(hitChip).join('')
    : `<div class="hit empty muted">Point the camera at a barcode. Hits land here.</div>`;
}

function showScanStatus(st) {
  const el = $('#scanStatus');
  if (!el) return;
  if (!ui.scanning && !st.error) { el.textContent = ''; return; }
  const engine = st.engine === 'native' ? 'Built in reader' : st.engine === 'ZXing' ? 'ZXing reader' : st.engine === 'starting' ? 'Starting camera' : '';
  const parts = [engine, st.frames ? `${fmtNum(st.frames)} frames read` : ''];
  if (st.error) parts.push(clean(st.error));
  el.textContent = parts.filter(Boolean).join(' · ');
  el.classList.toggle('warn-text', !!st.error);
}

function hitChip(r) {
  let line = 'Matching…';
  let cls = '';
  const top = r.candidates?.[0];
  if (r.noBarcode) { line = 'No barcode'; cls = 'warn'; }
  else if (r.status === 'added') { line = r.added?.auto ? 'Auto added' : 'Added'; cls = 'ok'; }
  else if (r.status === 'adding') line = 'Adding…';
  else if (r.status === 'review') line = r.autoEligible ? 'Exact match' : `${r.candidates.length} pressings`;
  else if (r.status === 'nomatch') { line = 'No match'; cls = 'warn'; }
  else if (r.status === 'parked') { line = 'Needs review'; cls = 'warn'; }
  const name = r.added ? r.added.title : top ? top.title : r.barcode || 'Record';
  return `<div class="hit glass ${cls}">
      <div class="hit-title">${esc(name)}</div>
      <div class="hit-sub">${esc(line)}</div>
    </div>`;
}

async function startScanning() {
  try {
    ui.scanning = true;
    render();
    await scanner.start();
  } catch (e) {
    ui.scanning = false;
    render();
    const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
    const why = clean(e?.message || e?.name || String(e));
    toast(denied ? 'Camera access was blocked. Allow it in Settings, Apps, Safari, Camera.' : `Could not start scanning. ${why}`, { duration: 7000 });
    showScanStatus({ engine: '', frames: 0, error: why });
  }
}

function stopScanning() {
  if (!scanner) return;
  scanner.stop();
  const was = ui.scanning;
  ui.scanning = false;
  // Each scanning session is its own batch.
  if (was || ui.batch) ui.batch = null;
  render();
}

function onHit(code) {
  ui.batch ||= eng.newBatch();
  eng.addScan(ui.batch, code);
  haptic();
  // iPhone web apps cannot vibrate on their own, so every hit gets a strong visual pulse.
  for (const el of [$('.scan-stage'), $('#scanCount')]) {
    if (!el) continue;
    el.classList.remove('hit-pulse');
    void el.offsetWidth;
    el.classList.add('hit-pulse');
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (ui.scanning) stopScanning();
    commitStaged();
  }
});

// ---------- Inbox ----------
function renderInbox() {
  const view = $('#view-inbox');
  const waiting = eng.reviewQueue().length;
  const batches = [...S.batches].reverse();
  view.innerHTML = `
    ${connectBanner()}
    <div class="hero">
      <div class="big-num">${fmtNum(waiting)}</div>
      <div class="muted">${waiting === 1 ? 'record waiting for review' : 'records waiting for review'}</div>
    </div>
    ${waiting ? `<button class="btn primary block" data-review-all>Review all</button>` : ''}
    ${eng.parkedList().length ? `<button class="btn glass block" data-parked>Needs review (${eng.parkedList().length})</button>` : ''}
    ${eng.photosWaiting().length ? `<button class="btn glass block" data-import>Import photo results (${eng.photosWaiting().length} waiting)</button>` : ''}
    <div class="section-label">Batches</div>
    <div class="stack">
      ${batches.length ? batches.map(batchCard).join('') : `<div class="card glass empty muted">No batches yet. Start scanning to make one.</div>`}
    </div>
    ${batches.length ? `<p class="muted small center">Hold a batch to delete it.</p>` : ''}`;
  view.querySelector('[data-review-all]')?.addEventListener('click', () => go('review', { batch: null, mode: 'queue' }));
  view.querySelector('[data-parked]')?.addEventListener('click', () => go('review', { batch: null, mode: 'parked' }));
  view.querySelector('[data-import]')?.addEventListener('click', importResults);
  $$('[data-batch]', view).forEach((el) => {
    let timer, sx, sy, held = false;
    el.addEventListener('pointerdown', (e) => {
      held = false; sx = e.clientX; sy = e.clientY;
      timer = setTimeout(() => { held = true; confirmDeleteBatch(el.dataset.batch); }, 550);
    });
    el.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 8) clearTimeout(timer); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => el.addEventListener(t, () => clearTimeout(timer)));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.onclick = () => { if (held) { held = false; return; } go('review', { batch: el.dataset.batch, mode: 'queue' }); };
  });
}

async function confirmDeleteBatch(bid) {
  const b = eng.batchById(bid);
  if (!b) return;
  const recs = eng.batchRecords(bid);
  const added = recs.filter((r) => r.status === 'added').length;
  const rest = recs.length - added;
  const ok = await confirmSheet(
    `Delete ${batchTitle(b)}?`,
    `${rest} ${rest === 1 ? 'record' : 'records'} not on Discogs will be deleted from Crate.` +
      (added ? ` The ${added} already added stay on Discogs and in Log.` : '') + ' This cannot be undone.',
    'Delete batch',
    'Keep it'
  );
  if (!ok) return;
  if (ui.batch && ui.batch.id === bid) ui.batch = null;
  if (ui.reviewBatch === bid) ui.reviewBatch = null;
  eng.deleteBatch(bid);
  toast(`${batchTitle(b)} deleted`);
}

function batchCard(b) {
  const recs = eng.batchRecords(b.id);
  const c = counts(recs);
  const photos = recs.filter((r) => r.photo?.requested);
  const photosDone = photos.filter((r) => r.photo?.processedAt).length;
  return `<button class="card glass batch" data-batch="${b.id}">
      <div class="batch-top">
        <div>
          <div class="batch-title">${esc(batchTitle(b))}</div>
          <div class="muted small">${esc(fmtDateTime(b.createdAt))}</div>
        </div>
        <div class="big-num md">${fmtNum(c.total)}</div>
      </div>
      <div class="stats">
        <span class="stat ok"><b>${c.added}</b> Added</span>
        <span class="stat"><b>${c.review}</b> To review</span>
        ${c.parked ? `<span class="stat"><b>${c.parked}</b> Needs review</span>` : ''}
        <span class="stat warn"><b>${c.nomatch}</b> No match</span>
        ${c.matching ? `<span class="stat"><b>${c.matching}</b> Matching</span>` : ''}
      </div>
      ${photos.length ? `<div class="progress"><i style="width:${Math.round((photosDone / photos.length) * 100)}%"></i></div><div class="muted small">Photos read ${photosDone} of ${photos.length}</div>` : ''}
    </button>`;
}

// ---------- Review ----------
function currentRecord() {
  if (ui.reviewMode === 'parked') {
    const list = eng.parkedList();
    if (ui.parkedIdx >= list.length) ui.parkedIdx = Math.max(0, list.length - 1);
    return { q: list, r: list[ui.parkedIdx] };
  }
  const q = eng.reviewQueue(ui.reviewBatch);
  return { q, r: q[0] };
}

function reviewSwitch() {
  const qn = eng.reviewQueue().length;
  const pn = eng.parkedList().length;
  return `<div class="segmented glass">
      <button data-mode="queue" class="${ui.reviewMode === 'queue' ? 'on' : ''}">Queue <b>${fmtNum(qn)}</b></button>
      <button data-mode="parked" class="${ui.reviewMode === 'parked' ? 'on' : ''}">Needs review <b>${fmtNum(pn)}</b></button>
    </div>`;
}

function bindReviewSwitch(view) {
  $$('[data-mode]', view).forEach((b) => (b.onclick = () => {
    if (ui.reviewMode === b.dataset.mode) return;
    ui.reviewMode = b.dataset.mode;
    if (ui.reviewMode === 'queue') ui.reviewBatch = null;
    ui.reviewKey = '';
    render();
  }));
}

function stepParked(d) {
  const n = eng.parkedList().length;
  if (n < 2) return;
  ui.parkedIdx = (ui.parkedIdx + d + n) % n;
  render();
}

function renderReview() {
  const view = $('#view-review');
  const { q, r } = currentRecord();
  const key = r
    ? `${ui.reviewMode}:${ui.parkedIdx}:${r.id}:${r.rev}:${r.status}:${ui.reviewBatch}:${r.photo?.requested || 0}:${r.photo?.processedAt || ''}:${!!r.photo?.searching}`
    : `none:${ui.reviewMode}:${ui.reviewBatch}:${eng.reviewQueue().length}:${eng.parkedList().length}:${S.records.filter((x) => x.status === 'matching').length}`;
  if (key === ui.reviewKey) {
    const left = $('#reviewLeft', view);
    if (left) left.textContent = ui.reviewMode === 'parked' ? `${ui.parkedIdx + 1} of ${q.length}` : fmtNum(q.length);
    const sw = $('.segmented', view);
    if (sw) { sw.outerHTML = reviewSwitch(); bindReviewSwitch(view); }
    updateReviewActive();
    return;
  }
  ui.reviewKey = key;
  ui.active = 0;

  if (!r && ui.reviewMode === 'parked') {
    view.innerHTML = `${reviewSwitch()}
      <div class="hero center">
        <div class="big-num">0</div>
        <div class="muted">Nothing in Needs review</div>
        <div class="muted small">Records you skip land here until you add them.</div>
      </div>`;
    bindReviewSwitch(view);
    return;
  }

  if (!r) {
    const matching = S.records.filter((x) => x.status === 'matching').length;
    const all = eng.reviewQueue().length;
    view.innerHTML = `${connectBanner()}${reviewSwitch()}
      <div class="hero center">
        <div class="big-num">0</div>
        <div class="muted">${ui.reviewBatch ? `${esc(batchTitle(eng.batchById(ui.reviewBatch)))} is all done` : 'Nothing waiting for review'}</div>
        ${matching ? `<div class="muted small">Still matching ${matching} ${matching === 1 ? 'record' : 'records'}…</div>` : ''}
      </div>
      ${ui.reviewBatch && all ? `<button class="btn primary block" data-all>Review everything else (${all})</button>` : ''}`;
    view.querySelector('[data-all]')?.addEventListener('click', () => go('review', { batch: null }));
    bindReviewSwitch(view);
    return;
  }

  const b = eng.batchById(r.batchId);
  const cands = r.candidates || [];
  const parked = ui.reviewMode === 'parked';
  view.innerHTML = `
    ${connectBanner()}
    ${reviewSwitch()}
    <div class="review-head ${parked ? 'swipeable' : ''}" id="reviewHead">
      <div>
        <div class="eyebrow">${esc(batchTitle(b))}</div>
        <div class="muted small">Scanned ${esc(fmtDateTime(b?.createdAt || r.scannedAt))}</div>
        <div class="muted small">${r.barcode ? `Barcode ${esc(r.barcode)}` : 'No barcode'}</div>
        <button class="btn glass small photo-btn" id="photoBtn">${ICON.camera}<span>${r.photo?.requested ? 'Retake photos' : 'Label photos'}</span></button>
      </div>
      ${parked
        ? `<div class="left parked-nav">
            <div class="row"><button class="icon-btn" data-step="-1" aria-label="Previous record" ${q.length < 2 ? 'disabled' : ''}>${ICON.prev}</button><button class="icon-btn" data-step="1" aria-label="Next record" ${q.length < 2 ? 'disabled' : ''}>${ICON.next}</button></div>
            <span class="muted small" id="reviewLeft">${ui.parkedIdx + 1} of ${q.length}</span>
          </div>`
        : `<div class="left"><span class="big-num sm" id="reviewLeft">${fmtNum(q.length)}</span><span class="muted small">left</span></div>`}
    </div>
    <div class="double-warn" id="doubleWarn" hidden>DOUBLE · This pressing is already in your collection. Adding it again keeps both.</div>
    <div class="carousel" id="carousel">
      ${cands.map((c, i) => pressCard(c, i, cands.length, matchTerms(r))).join('')}
      ${noneCard(r)}
    </div>
    <div class="dots" id="dots">${[...cands, null].map((_, i) => `<i data-i="${i}"></i>`).join('')}</div>
    <div class="tiles">
      <button class="tile glass" data-tile="media"><span class="tile-label">Media</span><span class="tile-value" id="tMedia"></span></button>
      <button class="tile glass" data-tile="sleeve"><span class="tile-label">Sleeve</span><span class="tile-value" id="tSleeve"></span></button>
      <button class="tile glass" data-tile="folder"><span class="tile-label">Folder</span><span class="tile-value" id="tFolder"></span></button>
    </div>
    <div class="row actions">
      <button class="btn glass icon-only" id="deleteBtn" aria-label="Delete this record">${ICON.trash}</button>
      <button class="btn glass" id="skipBtn">${parked ? 'Next' : 'Skip'}</button>
      <button class="btn primary grow" id="addBtn">Add to Discogs</button>
    </div>`;

  updateTiles();
  const car = $('#carousel', view);
  car.addEventListener('scroll', () => {
    const cards = [...car.children];
    const mid = car.scrollLeft + car.clientWidth / 2;
    let best = 0, bestD = Infinity;
    cards.forEach((c, i) => {
      const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid);
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best !== ui.active) { ui.active = best; updateReviewActive(); }
  }, { passive: true });
  attachLongPress(car, (idx) => { if (cands[idx]) openDetails(r, idx); });

  $$('[data-tile]', view).forEach((t) => (t.onclick = () => {
    const k = t.dataset.tile;
    if (k === 'folder') pickFolder(S.settings.folderId, (id) => { S.settings.folderId = id; eng.saveSettings(); updateTiles(); });
    else pickGrade(k, S.settings[k], (g) => { S.settings[k] = g; eng.saveSettings(); updateTiles(); });
  }));
  bindReviewSwitch(view);
  $('#deleteBtn').onclick = () => {
    const name = r.candidates[0] ? `${r.candidates[0].artist ? r.candidates[0].artist + ' · ' : ''}${r.candidates[0].title}` : r.barcode ? `Barcode ${r.barcode}` : 'No barcode';
    eng.removeRecord(r);
    toast('Deleted from Crate', { sub: name, duration: 5000, action: { label: 'Undo', fn: () => eng.restoreRecord(r) } });
  };
  if (parked) {
    $('#skipBtn').onclick = () => stepParked(1);
    $('#skipBtn').disabled = q.length < 2;
    $$('[data-step]', view).forEach((btn) => (btn.onclick = () => stepParked(Number(btn.dataset.step))));
    // Swipe the header left or right to move between records.
    const head = $('#reviewHead', view);
    let sx = null, sy = 0;
    head.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    head.addEventListener('touchend', (e) => {
      if (sx == null) return;
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      sx = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) stepParked(dx < 0 ? 1 : -1);
    });
  } else {
    $('#skipBtn').onclick = () => {
      eng.skip(r);
      toast('Moved to Needs review', {
        sub: r.candidates[0] ? `${r.candidates[0].artist ? r.candidates[0].artist + ' · ' : ''}${r.candidates[0].title}` : r.barcode ? `Barcode ${r.barcode}` : 'No barcode',
        duration: 5000,
        action: { label: 'Undo', fn: () => eng.unskip(r) },
      });
    };
  }
  $('#addBtn').onclick = () => onAdd(r);
  $('#photoBtn').onclick = () => takePhotos(r);
  view.querySelector('[data-import]')?.addEventListener('click', importResults);

  const form = $('#noneForm', view);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const query = form.query.value.trim();
    const runout = form.runout.value.trim();
    if (!query && !runout) return form.query.focus();
    if (!api.hasToken()) return openSettings();
    const status = $('#noneStatus', view);
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      const res = await eng.manualSearch(r, { query, runout }, (msg) => { if (status.isConnected) status.textContent = msg; });
      const msg = searchResultText(r, res);
      if (msg) toast(msg, { duration: 4500 });
    } catch (err) {
      if (status.isConnected) status.textContent = clean(err.message);
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  };
  updateReviewActive();
}

function searchResultText(r, res) {
  if (!res) return '';
  if (!r.candidates.length) return res.searched ? 'No results on Discogs. Try fewer words.' : '';
  if (!res.checked && !res.matched) return res.searched ? `${r.candidates.length} results, best first` : '';
  const capped = r.candidates.length > res.checked ? ` (checked the first ${res.checked})` : '';
  if (res.matched === 1) return 'Runout match found. It is the first card.';
  if (res.matched > 1) return `${res.matched} runout matches, shown first${capped}`;
  return `No runout match in ${res.checked} ${res.checked === 1 ? 'pressing' : 'pressings'}${capped}`;
}

// ---------- highlighting what you searched for ----------
const STOP = new Set(['the', 'and', 'of', 'a', 'an', 'in', 'on', 'to', 'lp', 'ep']);

function matchTerms(r) {
  const h = r.hint || {};
  const terms = new Set();
  const add = (v, min = 2) => { const n = normCode(v); if (n.length >= min && !STOP.has(n)) terms.add(n); };
  if (h.query) { add(h.query); h.query.split(/\s+/).forEach((w) => add(w)); }
  if (h.catno) add(h.catno);
  if (h.runout) { add(h.runout, 3); h.runout.split(/\s+/).forEach((w) => add(w, 3)); }
  if (r.barcode) add(r.barcode.replace(/^0+/, ''), 6);
  return { list: [...terms], runout: normCode(h.runout) };
}

const tolerantRe = (t) => new RegExp([...t].join('[^a-z0-9]*'), 'gi');

// Wrap every part of value that matches a search term in <mark>, ignoring
// spaces, punctuation and case. Runout lines also light up fully when the whole
// line sits inside the runout text you typed.
function hl(value, terms, { runout = false } = {}) {
  const s = String(value ?? '');
  if (!s || !terms || !terms.list.length) return esc(s);
  const ranges = [];
  for (const t of terms.list) {
    const re = tolerantRe(t);
    let m;
    while ((m = re.exec(s))) {
      if (!m[0].length) { re.lastIndex++; continue; }
      ranges.push([m.index, m.index + m[0].length]);
    }
  }
  if (runout && terms.runout) {
    const ns = normCode(s);
    if (ns.length >= 3 && terms.runout.includes(ns)) ranges.push([0, s.length]);
  }
  if (!ranges.length) return esc(s);
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [ranges[0].slice()];
  for (const [a, b] of ranges.slice(1)) {
    const last = merged[merged.length - 1];
    if (a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  let out = '';
  let pos = 0;
  for (const [a, b] of merged) {
    out += esc(s.slice(pos, a)) + '<mark>' + esc(s.slice(a, b)) + '</mark>';
    pos = b;
  }
  return out + esc(s.slice(pos));
}

function pressCard(c, i, n, terms) {
  const owned = eng.isOwned(c.id);
  const badges = [...c.reasons.map((x) => `<span class="badge">${BADGE[x]}</span>`), owned ? `<span class="badge double">DOUBLE</span>` : ''].join('');
  const meta = [
    ['Label', c.label],
    ['Catalog', c.catno],
    ['Country', c.country],
    ['Year', c.year],
    ['Format', (c.formats || []).join(', ')],
  ].filter(([, v]) => v);
  const runoutRow = c.runoutHit ? `<div class="press-runout"><dt>Runout match</dt><dd>${hl(c.runoutHit, terms, { runout: true })}</dd></div>` : '';
  return `<article class="press-card" data-idx="${i}">
      <div class="press-top">
        ${c.thumb ? `<img class="press-thumb" src="${esc(c.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="press-thumb blank"></div>`}
        <div class="press-badges">${badges}</div>
      </div>
      <div class="press-artist">${hl(c.artist, terms)}</div>
      <div class="press-title">${hl(c.title, terms)}</div>
      <dl class="press-meta">${meta.map(([k, v]) => `<div><dt>${k}</dt><dd>${hl(v, terms)}</dd></div>`).join('')}${runoutRow}</dl>
      <div class="press-foot"><span>${i + 1} of ${n}</span><span>Hold for details</span></div>
    </article>`;
}

function noneCard(r) {
  const h = r.hint || {};
  const heading = r.candidates?.length ? 'None of these?' : r.noBarcode ? 'No barcode' : 'No match yet';
  return `<article class="press-card none-card" data-idx="none">
      <div class="press-title">${heading}</div>
      <p class="none-text">Search Discogs by artist, title or catalog number. Add runout text from the dead wax to find the exact pressing. Runout alone checks the pressings above, or searches Discogs if there are none.</p>
      ${photoBlock(r)}
      ${h.lastResult && !r.photo?.searching ? `<p class="none-text"><b>Last search:</b> ${esc(searchResultText(r, h.lastResult))}</p>` : ''}
      <form id="noneForm" class="none-form" autocomplete="off">
        <input name="query" placeholder="Artist, title or catalog number" value="${esc(h.query || '')}" enterkeyhint="search">
        <input name="runout" placeholder="Runout or matrix text" value="${esc(h.runout || '')}" enterkeyhint="search">
        <button class="btn primary" type="submit">${ICON.search}<span>Search</span></button>
        <div class="none-status muted small" id="noneStatus"></div>
      </form>
    </article>`;
}

// What the Mac read from your label photos, or where the photos are at.
function photoBlock(r) {
  const p = r.photo;
  if (!p?.requested) return '';
  if (!p.processedAt) {
    return `<div class="photo-block"><p class="none-text"><b>Photos sent.</b> When the Mac has read them, import the results.</p>
      <button class="btn glass small" type="button" data-import>Import photo results</button></div>`;
  }
  if (p.error) {
    return `<div class="photo-block"><p class="none-text warn-text"><b>The Mac could not read these photos.</b> ${esc(clean(p.error))}</p></div>`;
  }
  const x = p.result || {};
  const row = (k, v) => (v ? `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>` : '');
  return `<div class="photo-block">
      ${p.thumb ? `<img class="photo-thumb" src="${esc(p.thumb)}" alt="">` : ''}
      <dl class="photo-read">
        ${row('Artist', x.artist)}${row('Title', x.title)}${row('Label', x.label)}${row('Catalog', x.catno)}
        ${row('Country', x.country)}${row('Year', x.year)}${row('Barcode', x.barcode)}
        ${x.runout?.length ? `<div><dt>Runout</dt><dd class="mono">${x.runout.map(esc).join('<br>')}</dd></div>` : ''}
        ${row('Notes', x.notes)}
      </dl>
      ${p.searching ? `<p class="none-text">Searching Discogs with what the photos say…</p>` : ''}
    </div>`;
}

function shortcutUrl(r) {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}&input=text&text=${encodeURIComponent(r.id)}`;
}

async function takePhotos(r) {
  if (!S.settings.photoSetupSeen) {
    const k = await choiceSheet('Label photos',
      `Crate hands off to the <b>${SHORTCUT_NAME}</b> shortcut, which takes up to 3 photos (back cover, label, runout) and saves them to iCloud Drive for your Mac to read. Is the shortcut set up on this phone?`,
      [{ key: 'go', label: 'Yes, take photos', primary: true }, { key: 'how', label: 'Show me how' }]);
    if (k === 'how') return openPhotoHelp();
    if (k !== 'go') return;
    S.settings.photoSetupSeen = true;
    eng.saveSettings();
  }
  eng.requestPhotos(r);
  location.href = shortcutUrl(r);
}

const PHOTO_STEPS = `
  <p class="sheet-text"><b>Once, in the Files app</b></p>
  <ol class="steps">
    <li>Open <b>iCloud Drive</b> and make a folder named <b>Crate</b>.</li>
    <li>Inside Crate, make two folders: <b>inbox</b> and <b>results</b>.</li>
  </ol>
  <p class="sheet-text"><b>Once, in the Shortcuts app</b></p>
  <ol class="steps">
    <li>Tap <b>+</b> to make a new shortcut. Name it exactly <b>${SHORTCUT_NAME}</b>.</li>
    <li>Add <b>Repeat</b> and set it to <b>3 times</b>.</li>
    <li>Inside the repeat, add <b>Take Photo</b>. Keep Show Camera Preview on.</li>
    <li>Below it, still inside, add <b>Set Name</b>. Set it to name the Photo as <b>Shortcut Input</b>, then type an underscore, then <b>Repeat Index</b>. Pick those two from the variables bar above the keyboard.</li>
    <li>Below that, add <b>Save File</b>. Turn off Ask Where to Save, pick iCloud Drive, Crate, <b>inbox</b>, and turn on Overwrite If File Exists.</li>
    <li>Tap the <b>i</b> at the bottom, turn on <b>Show in Share Sheet</b>, then make the top line read Receive <b>Text</b>. That lets Crate pass along which record the photos are for.</li>
  </ol>
  <p class="sheet-text"><b>Taking photos</b></p>
  <ol class="steps">
    <li>On a record in Review, tap <b>Label photos</b>. Shoot the back cover, the label, then the runout. Want fewer? Tap Cancel after the ones you need; the photos already taken are kept.</li>
    <li>Come back to Crate. The Mac reads the photos in a minute or two.</li>
    <li>Tap <b>Import photo results</b> in Inbox or on the record, open iCloud Drive, Crate, results, and select the files. Selecting all of them is fine; Crate skips ones it already has.</li>
  </ol>`;

function openPhotoHelp() {
  openSheet('Set up label photos', PHOTO_STEPS);
}

function importResults() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.multiple = true;
  input.hidden = true;
  document.body.append(input);
  input.onchange = async () => {
    const files = [...input.files];
    input.remove();
    if (!files.length) return;
    const list = [];
    let bad = 0;
    for (const f of files) {
      try {
        const j = JSON.parse(await f.text());
        if (j && typeof j === 'object' && j.id) list.push(j); else bad++;
      } catch { bad++; }
    }
    const res = eng.importPhotoResults(list);
    const parts = [];
    if (res.imported) parts.push(`${res.imported} read`);
    if (res.failed) parts.push(`${res.failed} could not be read`);
    if (res.same) parts.push(`${res.same} already imported`);
    if (res.unknown) parts.push(`${res.unknown} for records no longer in Crate`);
    if (bad) parts.push(`${bad} not Crate files`);
    toast(res.imported ? 'Photo results imported' : 'Nothing new to import', { sub: parts.join(' · ') });
  };
  input.click();
}

function updateTiles() {
  const m = $('#tMedia'), s = $('#tSleeve'), f = $('#tFolder');
  if (!m) return;
  m.textContent = S.settings.media;
  s.textContent = S.settings.sleeve;
  f.textContent = S.settings.folderId ? eng.folderName(S.settings.folderId) : 'Choose';
}

function updateReviewActive() {
  const { r } = currentRecord();
  if (!r) return;
  const c = r.candidates[ui.active];
  $$('#dots i').forEach((d, i) => d.classList.toggle('on', i === ui.active));
  const add = $('#addBtn');
  if (add) {
    add.disabled = !c;
    add.textContent = c ? 'Add to Discogs' : 'Pick a pressing';
  }
  const warn = $('#doubleWarn');
  if (warn) warn.hidden = !(c && eng.isOwned(c.id));
}

function attachLongPress(container, cb) {
  let timer, sx, sy, fired = false;
  container.addEventListener('pointerdown', (e) => {
    const card = e.target.closest('.press-card');
    if (!card || card.dataset.idx === 'none') return;
    fired = false;
    sx = e.clientX; sy = e.clientY;
    timer = setTimeout(() => { fired = true; haptic(); cb(Number(card.dataset.idx)); }, 450);
  });
  const cancel = () => clearTimeout(timer);
  container.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 8) cancel(); });
  container.addEventListener('pointerup', cancel);
  container.addEventListener('pointercancel', cancel);
  container.addEventListener('scroll', cancel, { passive: true });
  container.addEventListener('contextmenu', (e) => e.preventDefault());
  container.addEventListener('click', (e) => { if (fired) { e.preventDefault(); e.stopPropagation(); fired = false; } }, true);
}

// Details sheet: one page per pressing. Swipe left and right (or use the arrows)
// to move through them without closing. Closing lands the carousel on the same card.
function openDetails(r, start) {
  const cands = r.candidates || [];
  if (!cands.length) return;
  const terms = matchTerms(r);
  let cur = Math.min(Math.max(start, 0), cands.length - 1);
  const body = document.createElement('div');
  body.className = 'details';
  body.innerHTML = `
    <div class="pager-nav">
      <button class="icon-btn" data-prev aria-label="Previous pressing">${ICON.prev}</button>
      <span class="pager-count muted small"></span>
      <button class="icon-btn" data-next aria-label="Next pressing">${ICON.next}</button>
    </div>
    <div class="pager">${cands.map((c, i) => `<section class="page" data-i="${i}">${detailsPage(r, c, null, terms)}</section>`).join('')}</div>`;
  const sh = openSheet('Details', body, { onClose: () => scrollCarouselTo(cur) });
  const pager = body.querySelector('.pager');
  const pages = [...pager.children];
  const titleEl = body.closest('.sheet').querySelector('.sheet-head h2');
  const loaded = new Set();

  const load = async (i) => {
    if (i < 0 || i >= cands.length || loaded.has(i)) return;
    loaded.add(i);
    try {
      const rel = await eng.releaseDetails(cands[i].id);
      pages[i].innerHTML = detailsPage(r, cands[i], rel, terms);
    } catch (e) {
      loaded.delete(i);
      const info = pages[i].querySelector('.details-info');
      if (info) info.innerHTML = `<p class="muted">${esc(clean(e.message))}</p>`;
    }
  };

  const show = (i) => {
    cur = i;
    const c = cands[i];
    titleEl.textContent = `${c.artist ? c.artist + ' · ' : ''}${c.title}`;
    body.querySelector('.pager-count').textContent = `${i + 1} of ${cands.length}`;
    body.querySelector('[data-prev]').disabled = i === 0;
    body.querySelector('[data-next]').disabled = i === cands.length - 1;
    load(i);
    load(i + 1);
    load(i - 1);
  };

  const goTo = (i, smooth = true) => {
    const p = pages[i];
    if (p) pager.scrollTo({ left: p.offsetLeft - pager.offsetLeft, behavior: smooth ? 'smooth' : 'auto' });
  };

  pager.addEventListener('scroll', () => {
    const i = Math.round(pager.scrollLeft / pager.clientWidth);
    if (i !== cur && i >= 0 && i < cands.length) show(i);
  }, { passive: true });
  body.querySelector('[data-prev]').onclick = () => goTo(cur - 1);
  body.querySelector('[data-next]').onclick = () => goTo(cur + 1);
  body.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') goTo(cur - 1);
    if (e.key === 'ArrowRight') goTo(cur + 1);
  });

  show(cur);
  requestAnimationFrame(() => goTo(cur, false));
  return sh;
}

function detailsPage(r, c, rel, terms) {
  const photo = r.photo?.thumb || '';
  const badges = [...c.reasons.map((x) => `<span class="badge">${BADGE[x]}</span>`), eng.isOwned(c.id) ? `<span class="badge double">DOUBLE</span>` : ''].join('');
  const row = (k, v) => (v ? `<div class="drow"><dt>${k}</dt><dd>${v}</dd></div>` : '');
  let info = `<p class="muted">Loading details…</p>`;
  if (rel) {
    const runouts = eng.runoutsOf(rel);
    const bcs = rel.identifiers.filter((i) => /barcode/i.test(i.type));
    info = `<dl>
        ${row('Label', rel.labels.map((l) => hl(l.name, terms)).join('<br>'))}
        ${row('Catalog', rel.labels.map((l) => hl(l.catno, terms)).join('<br>'))}
        ${row('Country', hl(rel.country, terms))}
        ${row('Released', hl(rel.released, terms))}
        ${row('Format', rel.formats.map((f) => hl(f, terms)).join('<br>'))}
        ${row('Runout', runouts.length ? runouts.map((i) => `<span class="mono">${hl(i.value, terms, { runout: true })}</span>${i.description ? ` <span class="muted small">${esc(i.description)}</span>` : ''}`).join('<br>') : '<span class="muted">None listed</span>')}
        ${row('Barcode', bcs.map((i) => `<span class="mono">${hl(i.value, terms)}</span>`).join('<br>'))}
      </dl>
      ${rel.uri ? `<a class="btn glass small" href="${esc(rel.uri)}" target="_blank" rel="noopener noreferrer">Open on Discogs</a>` : ''}`;
  }
  return `<div class="page-head">
      <div class="press-artist">${hl(c.artist, terms)}</div>
      <div class="page-title">${hl(c.title, terms)}</div>
      ${badges ? `<div class="page-badges">${badges}</div>` : ''}
    </div>
    <div class="details-grid">
      <div class="details-photos">
        ${photo ? `<figure><img src="${esc(photo)}" alt=""><figcaption>Your photo</figcaption></figure>` : ''}
        ${c.thumb ? `<figure><img src="${esc(c.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer"><figcaption>Discogs</figcaption></figure>` : ''}
      </div>
      <div class="details-info">${info}</div>
    </div>`;
}

function scrollCarouselTo(i) {
  const car = $('#carousel');
  const card = car?.children[i];
  if (!card) return;
  car.scrollTo({ left: card.offsetLeft - car.offsetLeft - (car.clientWidth - card.offsetWidth) / 2, behavior: 'auto' });
}

async function onAdd(r) {
  const c = r.candidates[ui.active];
  if (!c) return;
  if (!eng.isReady()) { toast('Connect Discogs in Settings first'); openSettings(); return; }
  if (!S.settings.folderId) { toast('Choose a folder first'); return; }
  const opts = { media: S.settings.media, sleeve: S.settings.sleeve, folderId: S.settings.folderId };
  if (!S.settings.firstAddConfirmed) {
    const waiting = eng.pendingAutoCount() - (r.autoEligible ? 1 : 0);
    const ok = await confirmSheet(
      'First real add',
      `This writes to the Discogs collection of <b>${esc(S.meta.username)}</b>: <b>${esc(c.artist)} · ${esc(c.title)}</b> into ${esc(eng.folderName(opts.folderId))}, Media ${esc(opts.media)}, Sleeve ${esc(opts.sleeve)}.` +
        (S.settings.autoAdd && waiting > 0 ? `<br><br>After this, auto add switches on and adds the ${waiting} exact barcode ${waiting === 1 ? 'match' : 'matches'} waiting in Review.` : ''),
      'Add it'
    );
    if (!ok) return;
  }
  stageAdd(r, c, opts);
}

function stageAdd(r, c, opts) {
  commitStaged();
  const prev = r.status;
  opts = { ...opts, restore: prev };
  r.status = 'staged';
  const timer = setTimeout(commitStaged, 5000);
  ui.staged = { r, c, opts, timer };
  eng.emit();
  toast(`Adding to ${eng.folderName(opts.folderId)}`, {
    sub: `${c.artist ? c.artist + ' · ' : ''}${c.title}`,
    duration: 5000,
    action: {
      label: 'Undo',
      fn: () => {
        if (!ui.staged || ui.staged.r !== r) return;
        clearTimeout(ui.staged.timer);
        ui.staged = null;
        r.status = prev;
        eng.emit();
      },
    },
  });
}

function commitStaged() {
  const st = ui.staged;
  if (!st) return;
  ui.staged = null;
  clearTimeout(st.timer);
  eng.add(st.r, st.c, st.opts).then((rec) => {
    if (rec?.added?.double) toast('Added and tagged DOUBLE');
  }).catch(() => {});
}

// ---------- Log ----------
function renderLog() {
  const view = $('#view-log');
  if (!view.dataset.built) {
    view.dataset.built = '1';
    view.innerHTML = `
      <div class="hero"><div class="big-num" id="logTotal">0</div><div class="muted">added to Discogs</div></div>
      <label class="search glass">${ICON.search}<input id="logSearch" type="search" placeholder="Search artist, title, label" autocomplete="off"></label>
      <div class="chips" id="logChips"></div>
      <div class="stack" id="logList"></div>`;
    $('#logSearch').oninput = (e) => { ui.logQuery = e.target.value; drawLog(); };
    $('#logChips').onclick = (e) => {
      const b = e.target.closest('[data-f]');
      if (!b) return;
      ui.logFilter = b.dataset.f;
      drawLog();
    };
    $('#logList').onclick = onLogClick;
  }
  drawLog();
}

function drawLog() {
  const all = eng.addedRecords();
  $('#logTotal').textContent = fmtNum(all.length);
  const doubles = all.filter((r) => r.added.double).length;
  const chips = [['all', 'All'], ['double', `Doubles ${doubles}`], ...S.meta.folders.map((f) => [String(f.id), f.name])];
  $('#logChips').innerHTML = chips
    .map(([k, label]) => `<button class="chip ${ui.logFilter === k ? 'on' : ''} ${k === 'double' ? 'double' : ''}" data-f="${esc(k)}">${esc(label)}</button>`)
    .join('');
  const q = ui.logQuery.trim().toLowerCase();
  const list = all.filter((r) => {
    const a = r.added;
    if (ui.logFilter === 'double' && !a.double) return false;
    if (ui.logFilter !== 'all' && ui.logFilter !== 'double' && String(a.folderId) !== ui.logFilter) return false;
    if (q && !`${a.artist} ${a.title} ${a.label} ${a.catno}`.toLowerCase().includes(q)) return false;
    return true;
  });
  $('#logList').innerHTML = list.length
    ? list.map(logItem).join('')
    : `<div class="card glass empty muted">${all.length ? 'Nothing matches that filter.' : 'Nothing added yet.'}</div>`;
}

function logItem(r) {
  const a = r.added;
  return `<div class="log-item glass" data-id="${r.id}">
      ${a.thumb ? `<img class="log-thumb" src="${esc(a.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="log-thumb blank"></div>`}
      <div class="log-main" data-edit>
        <div class="log-artist">${esc(a.artist)}</div>
        <div class="log-title">${esc(a.title)}</div>
        <div class="log-meta">${esc(eng.folderName(a.folderId))} · ${esc(a.media)} / ${esc(a.sleeve)} · ${esc(fmtDateTime(a.at))}</div>
        <div class="tags">
          ${a.double ? '<span class="tag double">DOUBLE</span>' : ''}
          ${a.auto ? '<span class="tag">Auto</span>' : ''}
          ${a.gradeError ? '<span class="tag warn">Grades not saved</span>' : ''}
        </div>
      </div>
      <button class="btn glass small" data-undo>Undo</button>
    </div>`;
}

async function onLogClick(e) {
  const item = e.target.closest('.log-item');
  if (!item) return;
  const r = S.records.find((x) => x.id === item.dataset.id);
  if (!r) return;
  const undo = e.target.closest('[data-undo]');
  if (undo) {
    const a = r.added;
    const choice = await choiceSheet(
      'Remove from Discogs',
      `<b>${esc(a.artist ? a.artist + ' · ' : '')}${esc(a.title)}</b> comes out of your Discogs collection. What should Crate do with it after that?`,
      [
        { key: 'review', label: 'Send it back to Review', primary: true },
        { key: 'delete', label: 'Delete it from Crate too', danger: true },
        { key: 'cancel', label: 'Keep it on Discogs' },
      ]
    );
    if (choice !== 'review' && choice !== 'delete') return;
    undo.disabled = true;
    try {
      await eng.undoAdded(r);
      if (choice === 'delete') {
        eng.removeRecord(r);
        toast('Removed from Discogs and deleted from Crate');
      } else {
        toast('Removed from Discogs and sent back to Review');
      }
    } catch (err) {
      toast(err.message);
      if (undo.isConnected) undo.disabled = false;
    }
    return;
  }
  if (e.target.closest('[data-edit]')) openEdit(r);
}

function openEdit(r) {
  const a = r.added;
  const draft = { media: a.media, sleeve: a.sleeve, folderId: String(a.folderId) };
  const body = document.createElement('div');
  const draw = () => {
    body.innerHTML = `<div class="tiles">
        <button class="tile glass" data-k="media"><span class="tile-label">Media</span><span class="tile-value">${esc(draft.media)}</span></button>
        <button class="tile glass" data-k="sleeve"><span class="tile-label">Sleeve</span><span class="tile-value">${esc(draft.sleeve)}</span></button>
        <button class="tile glass" data-k="folder"><span class="tile-label">Folder</span><span class="tile-value">${esc(eng.folderName(draft.folderId))}</span></button>
      </div>
      <button class="btn primary block" data-save>Save to Discogs</button>`;
  };
  draw();
  const sh = openSheet(`${a.artist ? a.artist + ' · ' : ''}${a.title}`, body);
  body.onclick = async (e) => {
    const t = e.target.closest('[data-k]');
    if (t) {
      const k = t.dataset.k;
      if (k === 'folder') pickFolder(draft.folderId, (id) => { draft.folderId = id; draw(); });
      else pickGrade(k, draft[k], (g) => { draft[k] = g; draw(); });
      return;
    }
    const save = e.target.closest('[data-save]');
    if (save) {
      save.disabled = true;
      save.textContent = 'Saving…';
      try {
        await eng.editAdded(r, draft);
        toast('Saved');
        sh.close();
      } catch (err) {
        toast(err.message);
        save.disabled = false;
        save.textContent = 'Save to Discogs';
      }
    }
  };
}

// ---------- Settings ----------
function openSettings() {
  const body = document.createElement('div');
  body.className = 'settings';
  const draw = () => {
    const connected = !!S.meta.username && api.hasToken();
    body.innerHTML = `
      <section class="card glass">
        <h3>Discogs</h3>
        ${connected ? `<p>Connected as <b>${esc(S.meta.username)}</b></p>` : `<p class="muted small">Make a personal access token at discogs.com, Settings, Developers, then paste it here. It is stored only on this device.</p>`}
        <form id="tokenForm" class="token-form" autocomplete="off">
          <input id="tokenInput" type="password" placeholder="${connected ? 'Paste a new token to replace it' : 'Personal access token'}" autocomplete="off" autocapitalize="off" spellcheck="false">
          <button class="btn primary" type="submit">${connected ? 'Replace' : 'Save and connect'}</button>
        </form>
        ${S.connecting ? `<p class="muted small">Connecting…</p>` : ''}
        ${S.connectError ? `<p class="warn-text small">${esc(clean(S.connectError))}</p>` : ''}
        ${connected ? `<p class="muted small">Folders: ${S.meta.folders.map((f) => esc(f.name)).join(', ')}</p>` : ''}
      </section>
      <section class="card glass">
        <label class="toggle">
          <span><b>Auto add exact matches</b><span class="muted small">When a barcode has exactly one exact match, add it right away using the grades and folder carried over from your last record. ${S.settings.firstAddConfirmed ? '' : 'Starts after your first add by hand.'} Edit any of them later in Log.</span></span>
          <input type="checkbox" id="autoAdd" ${S.settings.autoAdd ? 'checked' : ''}><i></i>
        </label>
      </section>
      <section class="card glass">
        <h3>Label photos</h3>
        <p class="muted small">For records without a barcode match: photos go through the ${SHORTCUT_NAME} shortcut to iCloud Drive, your Mac reads them, and Crate imports what it found.${eng.photosWaiting().length ? ` ${eng.photosWaiting().length} waiting for results.` : ''}</p>
        <div class="row wrap">
          <button class="btn glass" id="photoImportBtn">Import results</button>
          <button class="btn glass" id="photoHelpBtn">How to set up</button>
        </div>
      </section>
      <section class="card glass">
        <h3>Collection index</h3>
        <p class="muted small">Crate keeps a list of releases you already own so it can flag DOUBLE instantly. ${S.ownedSyncedAt ? `${fmtNum(eng.ownedCount())} copies known, synced ${esc(fmtDateTime(S.ownedSyncedAt))}.` : 'Not synced yet.'}</p>
        <button class="btn glass" id="syncBtn" ${S.syncing || !connected ? 'disabled' : ''}>${S.syncing ? 'Syncing…' : 'Sync now'}</button>
      </section>
      <section class="card glass">
        <h3>This device</h3>
        <div class="row wrap">
          <button class="btn glass" id="forgetBtn" ${api.hasToken() ? '' : 'disabled'}>Forget token</button>
          <button class="btn glass" id="clearBtn">Clear batches and log</button>
        </div>
        <p class="muted small">Clearing only removes Crate's local lists. Nothing is removed from Discogs.</p>
      </section>
      <p class="muted small center">Crate · version ${APP_VERSION}</p>`;
  };
  const sig = () => [S.meta.username, api.hasToken(), S.connecting, S.connectError, S.syncing, S.ownedSyncedAt, S.settings.firstAddConfirmed, S.meta.folders.length].join('|');
  let last = sig();
  draw();
  const off = eng.on(() => {
    if (!body.isConnected) return;
    const now = sig();
    if (now !== last) { last = now; draw(); }
  });
  openSheet('Settings', body, { onClose: () => off() });

  body.addEventListener('submit', async (e) => {
    if (e.target.id !== 'tokenForm') return;
    e.preventDefault();
    const v = body.querySelector('#tokenInput').value.trim();
    if (!v) return;
    api.setToken(v);
    body.querySelector('#tokenInput').value = '';
    try {
      await eng.connect();
      toast(`Connected as ${S.meta.username}`);
    } catch {}
  });
  body.addEventListener('change', (e) => {
    if (e.target.id === 'autoAdd') {
      S.settings.autoAdd = e.target.checked;
      eng.saveSettings();
      if (S.settings.autoAdd) eng.runPendingAutoAdds();
    }
  });
  body.addEventListener('click', async (e) => {
    if (e.target.closest('#syncBtn')) eng.syncOwned();
    if (e.target.closest('#photoImportBtn')) importResults();
    if (e.target.closest('#photoHelpBtn')) openPhotoHelp();
    if (e.target.closest('#forgetBtn')) {
      if (await confirmSheet('Forget token', 'Crate will stop talking to Discogs on this device until you paste a token again.', 'Forget it', 'Keep it')) {
        api.clearToken();
        S.meta.username = '';
        eng.emit();
      }
    }
    if (e.target.closest('#clearBtn')) {
      if (await confirmSheet('Clear local lists', 'This empties Inbox, Review and Log on this device. Your Discogs collection is not touched.', 'Clear', 'Cancel')) {
        await eng.clearLocalData();
        toast('Local lists cleared');
      }
    }
  });
}

// ---------- boot ----------
go('scan');
eng.init().then(render);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
