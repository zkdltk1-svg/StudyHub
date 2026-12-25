/**
 * StudyHub JSON backup, integrity checksum, validation, and restore module.
 * Pure ES2022 browser module with zero external dependencies.
 */

import { STORES, getAllDataSnapshot, putMany, clearStore } from "./db.mjs";

export const BACKUP_SCHEMA_VERSION = 1;

const EXPECTED_APP_NAME = "StudyHub";
const STORE_PRIMARY_KEY = Object.freeze({
  textbooks: "id",
  questions: "id",
  cards: "id",
  studyLogs: "id",
  settings: "key",
});

/**
 * Check whether a value is a non-null plain object (not an Array).
 * @param {unknown} value
 * @returns {boolean}
 */
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Produce deterministic canonical JSON with recursively sorted object keys.
 * Matches JSON.stringify semantics for undefined values in objects and arrays.
 * @param {unknown} value
 * @returns {string}
 */
function canonicalJsonStringify(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (typeof value.toJSON === "function") {
    return canonicalJsonStringify(value.toJSON());
  }

  if (Array.isArray(value)) {
    const serializedItems = value.map((item) => {
      if (
        item === undefined ||
        typeof item === "function" ||
        typeof item === "symbol"
      ) {
        return "null";
      }
      return canonicalJsonStringify(item);
    });
    return `[${serializedItems.join(",")}]`;
  }

  const keys = Object.keys(value).sort();
  const entries = [];
  for (const key of keys) {
    const propVal = value[key];
    if (
      propVal === undefined ||
      typeof propVal === "function" ||
      typeof propVal === "symbol"
    ) {
      continue;
    }
    entries.push(`${JSON.stringify(key)}:${canonicalJsonStringify(propVal)}`);
  }
  return `{${entries.join(",")}}`;
}

/**
 * Encode a JS string into UTF-8 bytes without external dependencies.
 * @param {string} str
 * @returns {Uint8Array}
 */
function encodeUtf8(str) {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(str);
  }
  const bytes = [];
  for (let i = 0; i < str.length; i += 1) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(bytes);
}

/**
 * Compute deterministic FNV-1a 32-bit hex checksum over canonical JSON serialization.
 * @param {unknown} data
 * @returns {string} 8-character lowercase hex string
 */
export function computeChecksum(data) {
  const canonical = canonicalJsonStringify(data);
  const bytes = encodeUtf8(canonical);

  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }

  return hash.toString(16).padStart(8, "0");
}

/**
 * Create a full StudyHub backup payload from current IndexedDB state.
 * @returns {Promise<{
 *   schemaVersion: number,
 *   app: string,
 *   exportedAt: string,
 *   checksum: string,
 *   counts: Record<string, number>,
 *   data: Record<string, Array<object>>
 * }>}
 */
export async function createBackupPayload() {
  const data = await getAllDataSnapshot();
  const counts = {};
  for (const storeName of STORES) {
    counts[storeName] = Array.isArray(data[storeName]) ? data[storeName].length : 0;
  }
  const checksum = computeChecksum(data);

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: EXPECTED_APP_NAME,
    exportedAt: new Date().toISOString(),
    checksum,
    counts,
    data,
  };
}

/**
 * Validate a parsed backup payload before restoring.
 * @param {unknown} payload
 * @returns {{ valid: boolean, errors: string[], warnings: string[] }}
 */
export function validateBackupPayload(payload) {
  const errors = [];
  const warnings = [];

  if (!isPlainObject(payload)) {
    return {
      valid: false,
      errors: ["Backup payload must be a non-null JSON object."],
      warnings,
    };
  }

  if (payload.app !== EXPECTED_APP_NAME) {
    errors.push(
      `Invalid app identifier: expected "${EXPECTED_APP_NAME}", got "${String(payload.app)}".`
    );
  }

  if (payload.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    errors.push(
      `Unsupported schemaVersion: expected ${BACKUP_SCHEMA_VERSION}, got "${String(payload.schemaVersion)}".`
    );
  }

  if (
    typeof payload.exportedAt !== "string" ||
    Number.isNaN(Date.parse(payload.exportedAt))
  ) {
    warnings.push("Missing or invalid exportedAt ISO timestamp.");
  }

  if (!isPlainObject(payload.data)) {
    errors.push('Backup payload is missing a valid "data" object.');
    return { valid: false, errors, warnings };
  }

  // Warn about unexpected extra stores in data
  for (const key of Object.keys(payload.data)) {
    if (!STORES.includes(key)) {
      warnings.push(`Unknown store "${key}" in backup data will be ignored.`);
    }
  }

  // Validate required store arrays and item primary keys
  for (const storeName of STORES) {
    const items = payload.data[storeName];
    if (!Array.isArray(items)) {
      errors.push(`Store "${storeName}" must be an array.`);
      continue;
    }

    const pkField = STORE_PRIMARY_KEY[storeName];
    const seenKeys = new Set();

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!isPlainObject(item)) {
        errors.push(`Store "${storeName}" item at index ${i} must be an object.`);
        continue;
      }

      const pkValue = item[pkField];
      if (typeof pkValue !== "string" || pkValue.trim().length === 0) {
        errors.push(
          `Store "${storeName}" item at index ${i} is missing a valid string "${pkField}".`
        );
        continue;
      }

      if (seenKeys.has(pkValue)) {
        warnings.push(
          `Duplicate primary key "${pkValue}" found in store "${storeName}".`
        );
      }
      seenKeys.add(pkValue);
    }

    if (
      isPlainObject(payload.counts) &&
      typeof payload.counts[storeName] === "number" &&
      payload.counts[storeName] !== items.length
    ) {
      warnings.push(
        `Count mismatch for "${storeName}": metadata says ${payload.counts[storeName]}, actual is ${items.length}.`
      );
    }
  }

  // Validate checksum integrity
  if (typeof payload.checksum !== "string" || payload.checksum.trim().length === 0) {
    errors.push("Backup payload is missing a valid checksum string.");
  } else {
    const expectedChecksum = computeChecksum(payload.data);
    if (payload.checksum !== expectedChecksum) {
      errors.push(
        `Checksum mismatch: expected "${expectedChecksum}", got "${payload.checksum}".`
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Restore a validated backup payload into IndexedDB.
 * @param {object} payload
 * @param {{ mode?: "merge" | "replace" }} [options]
 * @returns {Promise<{
 *   ok: boolean,
 *   mode: string,
 *   restoredCounts: Record<string, number>,
 *   errors: string[]
 * }>}
 */
export async function restoreBackupPayload(payload, { mode = "merge" } = {}) {
  if (mode !== "merge" && mode !== "replace") {
    return {
      ok: false,
      mode,
      restoredCounts: {},
      errors: [`Invalid restore mode "${String(mode)}". Expected "merge" or "replace".`],
    };
  }

  const validation = validateBackupPayload(payload);
  if (!validation.valid) {
    return {
      ok: false,
      mode,
      restoredCounts: {},
      errors: validation.errors,
    };
  }

  const restoredCounts = {};

  if (mode === "replace") {
    for (const storeName of STORES) {
      await clearStore(storeName);
    }
  }

  for (const storeName of STORES) {
    const items = payload.data[storeName];
    await putMany(storeName, items);
    restoredCounts[storeName] = items.length;
  }

  return {
    ok: true,
    mode,
    restoredCounts,
    errors: [],
  };
}

/**
 * Trigger a browser file download for a backup payload JSON file.
 * @param {object} payload
 * @param {string} [filename]
 */
export function triggerBackupDownload(payload, filename) {
  if (typeof document === "undefined" || typeof Blob === "undefined") {
    throw new Error("triggerBackupDownload can only run in a browser environment.");
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  const targetName =
    typeof filename === "string" && filename.trim().length > 0
      ? filename.trim()
      : `studyhub-backup-${dateStamp}.json`;

  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = targetName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
