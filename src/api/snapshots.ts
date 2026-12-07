import type { WorldInfoData } from './lorebook';
import { host, hostStorage } from '@/st/host';

export interface WorldBookSnapshot {
  id: string;
  name: string;
  bookName: string;
  createdAt: number;
  activeCount: number;
  totalCount: number;
  states: Record<number, boolean>; // uid -> disable
}

const LEGACY_STORAGE_PREFIX = 'st_fluent_lorebook_snapshots:';
const IDB_NAME = 'fluent_lorebook_snapshots_v1';
const IDB_STORE = 'snapshots';

const memoryCache = new Map<string, WorldBookSnapshot[]>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function getLegacyStorageKey(bookName: string): string {
  return `${LEGACY_STORAGE_PREFIX}${encodeURIComponent(bookName.trim())}`;
}

function getBookKey(bookName: string): string {
  return bookName.trim();
}

function openSnapshotDB(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(resolve => {
    try {
      const idb = host.indexedDB;
      if (!idb) return resolve(null);
      const req = idb.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function idbGet(key: string): Promise<WorldBookSnapshot[] | null> {
  const db = await openSnapshotDB();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(key: string, list: WorldBookSnapshot[]): Promise<boolean> {
  const db = await openSnapshotDB();
  if (!db) return false;
  const plain = JSON.parse(JSON.stringify(list)) as WorldBookSnapshot[];
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(plain, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openSnapshotDB();
  if (!db) return;
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function readLegacyLocalSnapshots(bookName: string): WorldBookSnapshot[] | null {
  try {
    const raw = hostStorage.getItem(getLegacyStorageKey(bookName));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * 异步加载快照（主存 IndexedDB，并自动将历史 localStorage 快照无损迁移并释放配额）
 */
export async function loadSnapshotsAsync(bookName: string): Promise<WorldBookSnapshot[]> {
  const key = getBookKey(bookName);
  if (!key) return [];

  const [idbList, legacyList] = await Promise.all([
    idbGet(key),
    Promise.resolve(readLegacyLocalSnapshots(key)),
  ]);

  let merged: WorldBookSnapshot[] = idbList ? [...idbList] : [];

  if (legacyList && legacyList.length > 0) {
    const existingIds = new Set(merged.map(s => s.id));
    for (const item of legacyList) {
      if (item && item.id && !existingIds.has(item.id)) {
        merged.push(item);
        existingIds.add(item.id);
      }
    }
    merged.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const saved = await idbSet(key, merged);
    if (saved) {
      try {
        hostStorage.removeItem(getLegacyStorageKey(key));
      } catch {
        /* ignore */
      }
    }
  }

  memoryCache.set(key, merged);
  return merged;
}

/**
 * 同步读取快照（优先命中内存缓存，未水合时回退读取历史 localStorage）
 */
export function loadSnapshots(bookName: string): WorldBookSnapshot[] {
  const key = getBookKey(bookName);
  if (!key) return [];
  const cached = memoryCache.get(key);
  if (cached) return [...cached];

  const legacy = readLegacyLocalSnapshots(key);
  if (legacy) {
    memoryCache.set(key, legacy);
    return [...legacy];
  }
  return [];
}

export function saveSnapshotList(bookName: string, list: WorldBookSnapshot[]): void {
  const key = getBookKey(bookName);
  if (!key) return;
  const copy = [...list];
  memoryCache.set(key, copy);
  void idbSet(key, copy).then(ok => {
    if (!ok) {
      // IndexedDB 不可用时的保底降级
      try {
        hostStorage.setItem(getLegacyStorageKey(key), JSON.stringify(copy));
      } catch (err) {
        console.error('[Snapshots] Failed to persist snapshots:', err);
      }
    }
  });
}

export function deleteAllSnapshotsForBook(bookName: string): void {
  const key = getBookKey(bookName);
  if (!key) return;
  memoryCache.delete(key);
  void idbDelete(key);
  try {
    hostStorage.removeItem(getLegacyStorageKey(key));
  } catch {
    /* ignore */
  }
}

export function createSnapshot(bookName: string, snapshotName: string, data: WorldInfoData): WorldBookSnapshot {
  const list = loadSnapshots(bookName);
  const states: Record<number, boolean> = {};
  let activeCount = 0;
  let totalCount = 0;

  for (const [uidStr, entry] of Object.entries(data.entries)) {
    const uid = Number(uidStr);
    const isDisabled = Boolean(entry.disable);
    states[uid] = isDisabled;
    totalCount++;
    if (!isDisabled) activeCount++;
  }

  const id = Date.now().toString(36) + Math.random().toString(36).substring(2, 6);
  const snapshot: WorldBookSnapshot = {
    id,
    name: snapshotName.trim() || `快照 ${list.length + 1}`,
    bookName,
    createdAt: Date.now(),
    activeCount,
    totalCount,
    states,
  };

  list.unshift(snapshot);
  saveSnapshotList(bookName, list);
  return snapshot;
}

export function deleteSnapshot(bookName: string, id: string): boolean {
  const list = loadSnapshots(bookName);
  const idx = list.findIndex(s => s.id === id);
  if (idx === -1) return false;
  list.splice(idx, 1);
  saveSnapshotList(bookName, list);
  return true;
}

export function applySnapshot(snapshot: WorldBookSnapshot, data: WorldInfoData): boolean {
  if (!snapshot || !data?.entries) return false;
  let changed = false;

  for (const [uidStr, entry] of Object.entries(data.entries)) {
    const uid = Number(uidStr);
    if (uid in snapshot.states) {
      const targetDisable = snapshot.states[uid];
      if (entry.disable !== targetDisable) {
        entry.disable = targetDisable;
        changed = true;
      }
    }
  }

  return changed;
}

export interface SnapshotDiff {
  toEnable: number[]; // 当前停用，快照中启用
  toDisable: number[]; // 当前启用，快照中停用
  identical: boolean;
}

/**
 * 对比当前世界书开启状态与快照的差异
 */
export function compareSnapshot(snapshot: WorldBookSnapshot, data: WorldInfoData): SnapshotDiff {
  const toEnable: number[] = [];
  const toDisable: number[] = [];

  if (!snapshot || !data?.entries) {
    return { toEnable, toDisable, identical: true };
  }

  for (const [uidStr, entry] of Object.entries(data.entries)) {
    const uid = Number(uidStr);
    const currentDisabled = Boolean(entry.disable);
    const snapDisabled = snapshot.states[uid] ?? currentDisabled;

    if (currentDisabled && !snapDisabled) {
      toEnable.push(uid);
    } else if (!currentDisabled && snapDisabled) {
      toDisable.push(uid);
    }
  }

  return {
    toEnable,
    toDisable,
    identical: toEnable.length === 0 && toDisable.length === 0,
  };
}

/**
 * 使用当前条目启闭状态覆盖指定的快照
 */
export function overwriteSnapshot(snapshotId: string, bookName: string, data: WorldInfoData): boolean {
  const list = loadSnapshots(bookName);
  const snap = list.find(s => s.id === snapshotId);
  if (!snap || !data?.entries) return false;

  const states: Record<number, boolean> = {};
  let activeCount = 0;
  let totalCount = 0;

  for (const [uidStr, entry] of Object.entries(data.entries)) {
    const uid = Number(uidStr);
    const isDisabled = Boolean(entry.disable);
    states[uid] = isDisabled;
    totalCount++;
    if (!isDisabled) activeCount++;
  }

  snap.states = states;
  snap.activeCount = activeCount;
  snap.totalCount = totalCount;
  snap.createdAt = Date.now();

  saveSnapshotList(bookName, list);
  return true;
}
