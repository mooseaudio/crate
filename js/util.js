// Small shared helpers. Anything shown to the user goes through clean() so no
// hyphen or dash characters slip into the interface from error messages.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// App copy rule: never show hyphens, en dashes or em dashes in UI text we write.
export function clean(s) {
  return String(s ?? '').replace(/\s*[‐-―−-]+\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

const dtf = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const df = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
export const fmtDateTime = (ts) => dtf.format(new Date(ts));
export const fmtDate = (ts) => df.format(new Date(ts));
export const fmtNum = (n) => new Intl.NumberFormat('en-US').format(n);

export function normBarcode(s) {
  return String(s ?? '').replace(/\D/g, '').replace(/^0+/, '');
}

export function normCode(s) {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Discogs search titles come back as "Artist - Title".
export function splitTitle(t) {
  const s = String(t ?? '');
  const i = s.indexOf(' - ');
  if (i < 0) return { artist: '', title: s };
  return { artist: s.slice(0, i).replace(/\s*\(\d+\)$/, ''), title: s.slice(i + 3) };
}

export function lsGet(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}

export function lsSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

// Feedback on each barcode hit.
let hapticLabel;
export function haptic() {
  try { navigator.vibrate?.(25); } catch {}
  try {
    hapticLabel ||= document.getElementById('hapticLabel');
    hapticLabel?.click();
  } catch {}
}

let audio;
export function unlockAudio() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
  } catch {}
}

export function beep() {
  if (!audio) return;
  try {
    const t = audio.currentTime;
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(1480, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + 0.14);
  } catch {}
}
