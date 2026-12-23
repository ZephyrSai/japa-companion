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
    r.onsuccess = () => {
      const db = r.result;
      db.onclose = db.onversionchange = () => drop(db);
      resolve(db);
    };
    r.onerror = () => reject(r.error);
  });
  return dbp;
}
// Phones can drop the connection while the app is in the background; the next use opens a new one.
function drop(db) {
  dbp = null;
  try { db?.close(); } catch {}
}

function req(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function tx(store, mode, fn) {
  try { return await once(store, mode, fn); } catch { return once(store, mode, fn); } // with a fresh connection
}
async function once(store, mode, fn) {
  let db;
  try {
    db = await open();
    return await run(db, store, mode, fn);
  } catch (e) {
    drop(db);
    throw e;
  }
}
async function run(db, store, mode, fn) {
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
  const dump = {};
  for (const name of ['rounds', 'details', 'events']) dump[name] = await tx(name, 'readonly', (s) => s.getAll());
  const keys = await tx('kv', 'readonly', (s) => s.getAllKeys());
  dump.kv = {};
  for (const k of keys) dump.kv[k] = await kv.get(k);
  return dump;
}

// A backup is added to what is here. A round in progress on this device (keepCurrent) stays as it is.
export async function importAll(dump, keepCurrent = false) {
  for (const name of ['rounds', 'details']) {
    for (const row of dump[name] || []) await tx(name, 'readwrite', (s) => s.put(row));
  }
  // events are numbered separately on each device: go by their time
  const have = new Set((await events.all()).map((e) => e.t));
  for (const { id, ...e } of dump.events || []) if (!have.has(e.t)) await events.add(e);
  for (const [k, v] of Object.entries(dump.kv || {})) if (!(keepCurrent && k === 'current')) await kv.set(k, v);
}

export async function wipe() {
  for (const name of ['kv', 'rounds', 'details', 'events']) await tx(name, 'readwrite', (s) => s.clear());
}

export function localDate(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
