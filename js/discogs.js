// Discogs API client with a rate limited request queue.
// The token is read from localStorage on this device only and is sent solely in
// the Authorization header to api.discogs.com. It is never logged or put in a URL.

import { sleep } from './util.js';

const API = 'https://api.discogs.com';
const TOKEN_KEY = 'crate.token';
const WINDOW_MS = 60_000;
const LIMIT = 58; // Discogs allows 60 per minute for authenticated requests; keep a small margin.

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}
export function setToken(t) {
  try { localStorage.setItem(TOKEN_KEY, String(t).trim()); } catch {}
}
export function clearToken() {
  try { localStorage.removeItem(TOKEN_KEY); } catch {}
}
export const hasToken = () => !!getToken();

const hi = [];
const lo = [];
const stamps = [];
let running = false;
let pauseUntil = 0;

export const pending = () => hi.length + lo.length;

export function request(method, path, { query, body, priority = 'low' } = {}) {
  return new Promise((resolve, reject) => {
    const job = { method, path, query, body, resolve, reject, tries: 0 };
    (priority === 'high' ? hi : lo).push(job);
    run();
  });
}

async function gate() {
  for (;;) {
    const now = Date.now();
    while (stamps.length && now - stamps[0] >= WINDOW_MS) stamps.shift();
    let wait = 0;
    if (pauseUntil > now) wait = pauseUntil - now;
    else if (stamps.length >= LIMIT) wait = WINDOW_MS - (now - stamps[0]) + 50;
    if (wait <= 0) return;
    await sleep(wait);
  }
}

async function run() {
  if (running) return;
  running = true;
  try {
    while (hi.length || lo.length) {
      await gate();
      const job = hi.shift() || lo.shift();
      if (!job) break;
      stamps.push(Date.now());
      try {
        job.resolve(await send(job));
      } catch (e) {
        if (e.status === 429 && job.tries < 4) {
          job.tries++;
          pauseUntil = Date.now() + 61_000;
          hi.unshift(job);
        } else {
          job.reject(e);
        }
      }
    }
  } finally {
    running = false;
  }
}

async function send(job) {
  const token = getToken();
  if (!token) throw Object.assign(new Error('Add your Discogs token in Settings.'), { status: 401 });
  const url = new URL(API + job.path);
  if (job.query) {
    for (const [k, v] of Object.entries(job.query)) if (v != null && v !== '') url.searchParams.set(k, v);
  }
  const headers = {
    Authorization: `Discogs token=${token}`,
    Accept: 'application/vnd.discogs.v2.discogs+json',
  };
  let body;
  if (job.body) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(job.body);
  }
  let res;
  try {
    res = await fetch(url.href, { method: job.method, headers, body, cache: 'no-store', referrerPolicy: 'no-referrer' });
  } catch {
    throw Object.assign(new Error('Could not reach Discogs. Check your connection.'), { status: 0 });
  }
  if (res.status === 204) return null;
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) {
    let msg = data && data.message ? data.message : `Discogs returned error ${res.status}.`;
    if (res.status === 401) msg = 'Discogs did not accept the token. Check it in Settings.';
    throw Object.assign(new Error(msg), { status: res.status });
  }
  return data;
}

const enc = encodeURIComponent;
const coll = (u) => `/users/${enc(u)}/collection`;

export const identity = () => request('GET', '/oauth/identity', { priority: 'high' });
export const folders = (u) => request('GET', `${coll(u)}/folders`, { priority: 'high' });
export const createFolder = (u, name) => request('POST', `${coll(u)}/folders`, { body: { name }, priority: 'high' });
export const fields = (u) => request('GET', `${coll(u)}/fields`, { priority: 'high' });

export const searchBarcode = (barcode, priority = 'low') =>
  request('GET', '/database/search', { query: { barcode, type: 'release', per_page: 50 }, priority });
export const search = (q, priority = 'high') =>
  request('GET', '/database/search', { query: { q, type: 'release', per_page: 40 }, priority });
export const searchCatno = (catno, priority = 'high') =>
  request('GET', '/database/search', { query: { catno, type: 'release', per_page: 40 }, priority });

export const release = (id, priority = 'high') => request('GET', `/releases/${enc(id)}`, { priority });

export const instances = (u, rid) => request('GET', `${coll(u)}/releases/${enc(rid)}`, { priority: 'high' });

export const collectionPage = (u, page) =>
  request('GET', `${coll(u)}/folders/0/releases`, { query: { per_page: 100, page }, priority: 'low' });

export const addToFolder = (u, fid, rid) =>
  request('POST', `${coll(u)}/folders/${enc(fid)}/releases/${enc(rid)}`, { priority: 'high' });

export const setField = (u, fid, rid, iid, fieldId, value) =>
  request('POST', `${coll(u)}/folders/${enc(fid)}/releases/${enc(rid)}/instances/${enc(iid)}/fields/${enc(fieldId)}`, {
    body: { value },
    priority: 'high',
  });

export const moveInstance = (u, fid, rid, iid, newFid) =>
  request('POST', `${coll(u)}/folders/${enc(fid)}/releases/${enc(rid)}/instances/${enc(iid)}`, {
    body: { folder_id: Number(newFid) },
    priority: 'high',
  });

export const deleteInstance = (u, fid, rid, iid) =>
  request('DELETE', `${coll(u)}/folders/${enc(fid)}/releases/${enc(rid)}/instances/${enc(iid)}`, { priority: 'high' });
