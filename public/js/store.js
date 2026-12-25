/* Whole documents, kept in this browser so "Continue reading" can reopen a
   book or a pasted text without the file. IndexedDB because a novel does not
   fit in localStorage beside everything else. Every call is best effort: with
   no IndexedDB (private windows, the tests) reads give null and the reader
   falls back to fetching the link again. */

const NAME = 'rsvp';
const STORE = 'docs';
let opening = null;

function open() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  opening = opening || new Promise((resolve) => {
    try {
      const req = indexedDB.open(NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return opening;
}

async function run(mode, fn) {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result ?? null);
      tx.onerror = tx.onabort = () => resolve(null);
    } catch { resolve(null); }
  });
}

export const putDoc = (rec) => run('readwrite', (s) => s.put(rec));
export const getDoc = (id) => run('readonly', (s) => s.get(id));
export const dropDoc = (id) => run('readwrite', (s) => s.delete(id));
/** Delete every stored document the library no longer lists. */
export async function pruneDocs(keep) {
  const ids = await run('readonly', (s) => s.getAllKeys());
  for (const id of ids || []) if (!keep.has(id)) await dropDoc(id);
}
