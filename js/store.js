// IndexedDB storage. Everything stays on this device.
const DB_NAME = 'japa-companion';
const DB_VER = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = () => {
      const db = r.result;
      db.createObjectStore('kv');
      const rounds = db.createObjectStore('rounds', { keyPath: 'id' });
      rounds.createIndex('date', 'date');
      db.createObjectStore('details', { keyPath: 'id' });
      const ev = db.createObjectStore('events', { keyPath: 'id', autoIncrement: true });
      ev.createIndex('date', 'date');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}

function req(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function tx(store, mode, fn) {
  const db = await open();
  const t = db.transaction(store, mode);
  const out = fn(t.objectStore(store));
  const res = out instanceof IDBRequest ? await req(out) : out;
  await new Promise((resolve, reject) => {
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
  return res;
}

export const kv = {
  get: (k) => tx('kv', 'readonly', (s) => s.get(k)),
  set: (k, v) => tx('kv', 'readwrite', (s) => s.put(v, k)),
  del: (k) => tx('kv', 'readwrite', (s) => s.delete(k)),
};

export const rounds = {
  put: (r) => tx('rounds', 'readwrite', (s) => s.put(r)),
  get: (id) => tx('rounds', 'readonly', (s) => s.get(id)),
  del: (id) => tx('rounds', 'readwrite', (s) => s.delete(id)),
  all: () => tx('rounds', 'readonly', (s) => s.getAll()),
  between: (d0, d1) => tx('rounds', 'readonly', (s) => s.index('date').getAll(IDBKeyRange.bound(d0, d1))),
};

export const details = {
  put: (d) => tx('details', 'readwrite', (s) => s.put(d)),
  get: (id) => tx('details', 'readonly', (s) => s.get(id)),
  del: (id) => tx('details', 'readwrite', (s) => s.delete(id)),
};

export const events = {
  add: (e) => tx('events', 'readwrite', (s) => s.add(e)),
  between: (d0, d1) => tx('events', 'readonly', (s) => s.index('date').getAll(IDBKeyRange.bound(d0, d1))),
  all: () => tx('events', 'readonly', (s) => s.getAll()),
};

export async function exportAll() {
  const db = await open();
  const dump = {};
  for (const name of ['rounds', 'details', 'events']) dump[name] = await tx(name, 'readonly', (s) => s.getAll());
  const keys = await tx('kv', 'readonly', (s) => s.getAllKeys());
  dump.kv = {};
  for (const k of keys) dump.kv[k] = await kv.get(k);
  db; // keep reference
  return dump;
}

export async function importAll(dump) {
  for (const name of ['rounds', 'details', 'events']) {
    for (const row of dump[name] || []) await tx(name, 'readwrite', (s) => s.put(row));
  }
  for (const [k, v] of Object.entries(dump.kv || {})) await kv.set(k, v);
}

export async function wipe() {
  for (const name of ['kv', 'rounds', 'details', 'events']) await tx(name, 'readwrite', (s) => s.clear());
}

export function localDate(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
