// IndexedDB storage for batches, records and cached Discogs lookups.

let dbp;

function open() {
  dbp ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('crate', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('batches', { keyPath: 'id' });
      db.createObjectStore('records', { keyPath: 'id' });
      db.createObjectStore('cache', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req && 'result' in req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const all = (store) => tx(store, 'readonly', (s) => s.getAll());
export const get = (store, key) => tx(store, 'readonly', (s) => s.get(key));
export const put = (store, value) => tx(store, 'readwrite', (s) => s.put(value));
export const del = (store, key) => tx(store, 'readwrite', (s) => s.delete(key));
export const clear = (store) => tx(store, 'readwrite', (s) => s.clear());

export async function cacheGet(key) {
  const row = await get('cache', key).catch(() => null);
  return row ? row.value : undefined;
}

export function cacheSet(key, value) {
  return put('cache', { key, value }).catch(() => {});
}
