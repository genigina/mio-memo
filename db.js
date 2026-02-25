// IndexedDB helper (notes + photo blobs)
const DB_NAME = "memo_pwa_db";
const DB_VER = 1;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("notes")) {
        const store = db.createObjectStore("notes", { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(["notes"], mode);
    const store = t.objectStore("notes");
    fn(store, resolve, reject);
    t.oncomplete = () => { db.close(); };
    t.onerror = () => { reject(t.error); db.close(); };
  });
}

export async function putNote(note) {
  return tx("readwrite", (store, resolve) => {
    store.put(note);
    resolve(true);
  });
}

export async function deleteNote(id) {
  return tx("readwrite", (store, resolve) => {
    store.delete(id);
    resolve(true);
  });
}

export async function getAllNotes() {
  return tx("readonly", (store, resolve) => {
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
  });
}

export async function getNote(id) {
  return tx("readonly", (store, resolve) => {
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result || null);
  });
}