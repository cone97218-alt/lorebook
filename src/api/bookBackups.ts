import type { WorldInfoData } from './lorebook';
import { host, hostStorage } from '@/st/host';

/**
 * 世界书整本备份（IndexedDB，按书名分桶，最多保留 8 份）
 * 用于角色卡更新世界书前的自动备份与手动备份，可随时一键恢复。
 */

export interface BookBackupSummary {
  added?: number;
  modified?: number;
  removed?: number;
  unchanged?: number;
}

export interface BookBackup {
  id: string;
  bookName: string;
  createdAt: number;
  /** card-update = 角色卡更新前自动备份；manual = 手动备份；restore = 恢复前自动备份 */
  reason: 'card-update' | 'manual' | 'restore';
  source?: string;
  note?: string;
  summary?: BookBackupSummary;
  entryCount: number;
  data: WorldInfoData;
}

const IDB_NAME = 'fluent_lorebook_book_backups_v1';
const IDB_STORE = 'backups';
const LEGACY_PREFIX = 'st_fluent_lorebook_backups:';
const MAX_PER_BOOK = 8;

const memoryCache = new Map<string, BookBackup[]>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function bookKey(bookName: string): string {
  return bookName.trim();
}

function openDB(): Promise<IDBDatabase | null> {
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

async function idbGet(key: string): Promise<BookBackup[] | null> {
  const db = await openDB();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as BookBackup[]) : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(key: string, list: BookBackup[]): Promise<boolean> {
  const db = await openDB();
  if (!db) return false;
  const plain = JSON.parse(JSON.stringify(list)) as BookBackup[];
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
  const db = await openDB();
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

function readLegacy(bookName: string): BookBackup[] | null {
  try {
    const raw = hostStorage.getItem(`${LEGACY_PREFIX}${encodeURIComponent(bookName)}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BookBackup[]) : null;
  } catch {
    return null;
  }
}

function persist(bookName: string, list: BookBackup[]): void {
  const key = bookKey(bookName);
  const copy = [...list];
  memoryCache.set(key, copy);
  void idbSet(key, copy).then(ok => {
    if (!ok) {
      try {
        hostStorage.setItem(`${LEGACY_PREFIX}${encodeURIComponent(bookName)}`, JSON.stringify(copy));
      } catch (err) {
        console.warn('[Backups] 无法持久化备份:', err);
      }
    }
  });
}

export async function loadBookBackupsAsync(bookName: string): Promise<BookBackup[]> {
  const key = bookKey(bookName);
  if (!key) return [];
  const [idbList, legacyList] = await Promise.all([idbGet(key), Promise.resolve(readLegacy(key))]);
  const merged: BookBackup[] = idbList ? [...idbList] : [];
  if (legacyList && legacyList.length > 0) {
    const ids = new Set(merged.map(b => b.id));
    for (const b of legacyList) {
      if (b && b.id && !ids.has(b.id)) {
        merged.push(b);
        ids.add(b.id);
      }
    }
    merged.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    persist(key, merged);
  }
  memoryCache.set(key, merged);
  return merged;
}

export function loadBookBackups(bookName: string): BookBackup[] {
  const key = bookKey(bookName);
  if (!key) return [];
  const cached = memoryCache.get(key);
  if (cached) return [...cached];
  const legacy = readLegacy(key);
  if (legacy) {
    memoryCache.set(key, legacy);
    return [...legacy];
  }
  return [];
}

export function createBookBackup(
  bookName: string,
  data: WorldInfoData,
  meta: { reason: BookBackup['reason']; source?: string; note?: string; summary?: BookBackupSummary },
): BookBackup | null {
  const key = bookKey(bookName);
  if (!key || !data || !data.entries) return null;

  let snapshot: WorldInfoData;
  try {
    snapshot = JSON.parse(JSON.stringify(data)) as WorldInfoData;
  } catch {
    return null;
  }

  const list = loadBookBackups(key);
  const backup: BookBackup = {
    id: `bk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    bookName: key,
    createdAt: Date.now(),
    reason: meta.reason,
    source: meta.source,
    note: meta.note,
    summary: meta.summary,
    entryCount: Object.keys(snapshot.entries || {}).length,
    data: snapshot,
  };
  list.unshift(backup);
  if (list.length > MAX_PER_BOOK) list.length = MAX_PER_BOOK;
  persist(key, list);
  return backup;
}

export function getBookBackup(bookName: string, id: string): BookBackup | null {
  return loadBookBackups(bookName).find(b => b.id === id) ?? null;
}

export function deleteBookBackup(bookName: string, id: string): boolean {
  const list = loadBookBackups(bookName);
  const idx = list.findIndex(b => b.id === id);
  if (idx === -1) return false;
  list.splice(idx, 1);
  persist(bookName, list);
  return true;
}

export function deleteAllBookBackups(bookName: string): void {
  const key = bookKey(bookName);
  if (!key) return;
  memoryCache.delete(key);
  void idbDelete(key);
  try {
    hostStorage.removeItem(`${LEGACY_PREFIX}${encodeURIComponent(key)}`);
  } catch {
    /* ignore */
  }
}

export function formatBackupReason(reason: BookBackup['reason']): string {
  if (reason === 'card-update') return '角色卡更新前自动备份';
  if (reason === 'restore') return '恢复前自动备份';
  return '手动备份';
}
