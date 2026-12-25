/**
 * StudyHub IndexedDB storage layer.
 * Pure ES2022 browser module with zero external dependencies.
 */

import { getSampleData } from "./sample-data.mjs";

export const DB_NAME = "StudyHubDB";
export const DB_VERSION = 1;
export const STORES = ["textbooks", "questions", "cards", "studyLogs", "settings"];

const STORE_KEY_PATHS = Object.freeze({
  textbooks: "id",
  questions: "id",
  cards: "id",
  studyLogs: "id",
  settings: "key",
});

/** @type {Promise<IDBDatabase> | null} */
let dbPromise = null;

/**
 * Validate store name against allowed STORES.
 * @param {string} storeName
 */
function assertValidStore(storeName) {
  if (typeof storeName !== "string" || !STORES.includes(storeName)) {
    throw new Error(
      `Invalid IndexedDB store name "${String(storeName)}". Expected one of: ${STORES.join(", ")}.`
    );
  }
}

/**
 * Wrap an IDBRequest in a Promise.
 * @template T
 * @param {IDBRequest<T>} request
 * @returns {Promise<T>}
 */
function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

/**
 * Open (or return cached promise for) the StudyHub IndexedDB database.
 * @returns {Promise<IDBDatabase>}
 */
export function openDB() {
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      dbPromise = null;
      reject(new Error("IndexedDB is not available in this environment."));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      for (const storeName of STORES) {
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName, {
            keyPath: STORE_KEY_PATHS[storeName],
          });
        }
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error(`Failed to open IndexedDB "${DB_NAME}".`));
    };

    request.onblocked = () => {
      dbPromise = null;
      reject(
        new Error(
          `Opening IndexedDB "${DB_NAME}" was blocked by another open connection.`
        )
      );
    };
  });

  return dbPromise;
}

/**
 * Retrieve all items from an object store.
 * @param {string} storeName
 * @returns {Promise<Array<object>>}
 */
export async function getAll(storeName) {
  assertValidStore(storeName);
  const db = await openDB();
  const tx = db.transaction(storeName, "readonly");
  const store = tx.objectStore(storeName);
  const result = await requestToPromise(store.getAll());
  return Array.isArray(result) ? result : [];
}

/**
 * Retrieve a single item by primary key from an object store.
 * @param {string} storeName
 * @param {IDBValidKey} id
 * @returns {Promise<object | undefined>}
 */
export async function getById(storeName, id) {
  assertValidStore(storeName);
  const db = await openDB();
  const tx = db.transaction(storeName, "readonly");
  const store = tx.objectStore(storeName);
  return requestToPromise(store.get(id));
}

/**
 * Insert or update a single item in an object store.
 * @param {string} storeName
 * @param {object} item
 * @returns {Promise<IDBValidKey>}
 */
export async function putItem(storeName, item) {
  assertValidStore(storeName);
  if (!item || typeof item !== "object") {
    throw new Error(`putItem("${storeName}") requires a non-null object item.`);
  }
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    let key;
    const req = store.put(item);
    req.onsuccess = () => {
      key = req.result;
    };
    tx.oncomplete = () => resolve(key);
    tx.onerror = () =>
      reject(tx.error ?? req.error ?? new Error(`Failed to put item into "${storeName}".`));
    tx.onabort = () =>
      reject(tx.error ?? new Error(`Transaction aborted while putting item into "${storeName}".`));
  });
}

/**
 * Insert or update multiple items atomically in an object store.
 * @param {string} storeName
 * @param {Array<object>} items
 * @returns {Promise<number>} Number of items written
 */
export async function putMany(storeName, items) {
  assertValidStore(storeName);
  if (!Array.isArray(items)) {
    throw new Error(`putMany("${storeName}") requires an array of items.`);
  }
  if (items.length === 0) {
    return 0;
  }

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);

    for (const item of items) {
      if (!item || typeof item !== "object") {
        tx.abort();
        reject(new Error(`putMany("${storeName}") encountered a non-object item.`));
        return;
      }
      store.put(item);
    }

    tx.oncomplete = () => resolve(items.length);
    tx.onerror = () =>
      reject(tx.error ?? new Error(`Failed to put ${items.length} items into "${storeName}".`));
    tx.onabort = () =>
      reject(tx.error ?? new Error(`Transaction aborted while writing to "${storeName}".`));
  });
}

/**
 * Delete a single item by primary key from an object store.
 * @param {string} storeName
 * @param {IDBValidKey} id
 * @returns {Promise<void>}
 */
export async function deleteItem(storeName, id) {
  assertValidStore(storeName);
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error(`Failed to delete item from "${storeName}".`));
    tx.onabort = () =>
      reject(tx.error ?? new Error(`Transaction aborted while deleting from "${storeName}".`));
  });
}

/**
 * Clear all items from an object store.
 * @param {string} storeName
 * @returns {Promise<void>}
 */
export async function clearStore(storeName) {
  assertValidStore(storeName);
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    store.clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error(`Failed to clear store "${storeName}".`));
    tx.onabort = () =>
      reject(tx.error ?? new Error(`Transaction aborted while clearing "${storeName}".`));
  });
}

/**
 * Seed the database with initial sample data only if textbooks, questions, and cards are all empty.
 * @returns {Promise<{ seeded: boolean }>}
 */
export async function seedIfEmpty() {
  const [textbooks, questions, cards] = await Promise.all([
    getAll("textbooks"),
    getAll("questions"),
    getAll("cards"),
  ]);

  if (textbooks.length > 0 || questions.length > 0 || cards.length > 0) {
    return { seeded: false };
  }

  const sample = getSampleData();
  await Promise.all(
    STORES.map((storeName) => putMany(storeName, sample[storeName] ?? []))
  );

  return { seeded: true };
}

/**
 * Read a complete snapshot of all stores.
 * @returns {Promise<{
 *   textbooks: Array<object>,
 *   questions: Array<object>,
 *   cards: Array<object>,
 *   studyLogs: Array<object>,
 *   settings: Array<object>
 * }>}
 */
export async function getAllDataSnapshot() {
  const [textbooks, questions, cards, studyLogs, settings] = await Promise.all([
    getAll("textbooks"),
    getAll("questions"),
    getAll("cards"),
    getAll("studyLogs"),
    getAll("settings"),
  ]);

  return {
    textbooks,
    questions,
    cards,
    studyLogs,
    settings,
  };
}
