export interface QueuedOperation {
  operationId: string;
  deviceTicket: string;
  endpoint: '/api/orders' | '/api/reports';
  payload: Record<string, any>;
  version?: number;
  createdAtIso: string;
  status: 'Pending' | 'Synced' | 'Needs review';
  errorMessage?: string;
  summary: string;
}

const DB_NAME = 'LaundryDeskOfflineDB';
const DB_VERSION = 1;
const STORE_QUEUE = 'encrypted_queue';
const STORE_CACHE = 'encrypted_cache';

async function getDeviceCryptoKey(): Promise<CryptoKey | null> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) return null;
  try {
    const rawMaterial = new TextEncoder().encode(
      'LaundryDesk-Nairobi-DeviceKey-v1-254'
    );
    const hash = await window.crypto.subtle.digest('SHA-256', rawMaterial);
    return await window.crypto.subtle.importKey(
      'raw',
      hash,
      { name: 'AES-GCM' },
      false,
      ['encrypt', 'decrypt']
    );
  } catch {
    return null;
  }
}

async function encryptPayload(data: unknown): Promise<string> {
  const jsonStr = JSON.stringify(data);
  const key = await getDeviceCryptoKey();
  if (!key || typeof window === 'undefined') {
    return btoa(encodeURIComponent(jsonStr));
  }
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(jsonStr);
  const cipherBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );
  const cipherArray = Array.from(new Uint8Array(cipherBuffer));
  const ivArray = Array.from(iv);
  return JSON.stringify({ iv: ivArray, data: cipherArray });
}

async function decryptPayload<T>(cipherText: string): Promise<T | null> {
  try {
    const key = await getDeviceCryptoKey();
    if (!key || !cipherText.startsWith('{')) {
      return JSON.parse(decodeURIComponent(atob(cipherText))) as T;
    }
    const parsed = JSON.parse(cipherText);
    const iv = new Uint8Array(parsed.iv);
    const data = new Uint8Array(parsed.data);
    const plainBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      data
    );
    const plainStr = new TextDecoder().decode(plainBuffer);
    return JSON.parse(plainStr) as T;
  } catch {
    return null;
  }
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'operationId' });
      }
      if (!db.objectStoreNames.contains(STORE_CACHE)) {
        db.createObjectStore(STORE_CACHE, { keyPath: 'cacheKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineOperation(
  op: Omit<QueuedOperation, 'createdAtIso' | 'status'>
): Promise<QueuedOperation> {
  const fullOp: QueuedOperation = {
    ...op,
    createdAtIso: new Date().toISOString(),
    status: 'Pending',
  };
  const encrypted = await encryptPayload(fullOp);
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put({
      operationId: fullOp.operationId,
      createdAtIso: fullOp.createdAtIso,
      cipher: encrypted,
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return fullOp;
}

export async function listQueuedOperations(): Promise<QueuedOperation[]> {
  try {
    const db = await openOfflineDb();
    const rawRows = await new Promise<Array<{ operationId: string; cipher: string }>>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, 'readonly');
        const req = tx.objectStore(STORE_QUEUE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      }
    );
    const decrypted: QueuedOperation[] = [];
    for (const row of rawRows) {
      const item = await decryptPayload<QueuedOperation>(row.cipher);
      if (item) decrypted.push(item);
    }
    return decrypted.sort(
      (a, b) =>
        new Date(a.createdAtIso).getTime() - new Date(b.createdAtIso).getTime()
    );
  } catch {
    return [];
  }
}

export async function updateQueuedOperationStatus(
  operationId: string,
  status: 'Pending' | 'Synced' | 'Needs review',
  errorMessage?: string
): Promise<void> {
  const all = await listQueuedOperations();
  const target = all.find((o) => o.operationId === operationId);
  if (!target) return;
  const updated: QueuedOperation = {
    ...target,
    status,
    errorMessage,
  };
  const encrypted = await encryptPayload(updated);
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put({
      operationId,
      createdAtIso: updated.createdAtIso,
      cipher: encrypted,
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removeQueuedOperation(operationId: string): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).delete(operationId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveEncryptedCache(
  cacheKey: string,
  value: unknown
): Promise<void> {
  try {
    const cipher = await encryptPayload({
      savedAtIso: new Date().toISOString(),
      value,
    });
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CACHE, 'readwrite');
      tx.objectStore(STORE_CACHE).put({ cacheKey, cipher });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadEncryptedCache<T>(
  cacheKey: string
): Promise<{ savedAtIso: string; value: T } | null> {
  try {
    const db = await openOfflineDb();
    const row = await new Promise<{ cacheKey: string; cipher: string } | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_CACHE, 'readonly');
        const req = tx.objectStore(STORE_CACHE).get(cacheKey);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }
    );
    if (!row) return null;
    return await decryptPayload<{ savedAtIso: string; value: T }>(row.cipher);
  } catch {
    return null;
  }
}
