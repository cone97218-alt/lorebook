import type { WorldInfoData } from '@/api/lorebook';
import { hostStorage } from '@/st/host';

export type BookScopeFilter = 'all' | 'character' | 'chat' | 'global';

export type SortOrder =
  | 'priority'
  | 'custom'
  | 'title_asc'
  | 'title_desc'
  | 'token_asc'
  | 'token_desc'
  | 'depth_asc'
  | 'depth_desc'
  | 'order_asc'
  | 'order_desc'
  | 'uid_asc'
  | 'uid_desc'
  | 'prob_asc'
  | 'prob_desc';

export const LAST_BOOK_STORAGE_KEY = 'st_fluent_lorebook.last_book';
export const SCOPE_BOOKS_STORAGE_KEY = 'st_fluent_lorebook.scope_books';
export const LAST_SCOPE_STORAGE_KEY = 'st_fluent_lorebook.last_scope';
export const SORT_STORAGE_KEY = 'st_fluent_lorebook.sort_order';
export const BOOK_SORT_STORAGE_KEY = 'st_fluent_lorebook.book_sort_orders';

const DISPLAY_GROUP_STORAGE_PREFIX = 'st_fluent_lorebook_display_groups:';
const LEGACY_GROUP_STORAGE_PREFIX = 'st_fluent_lorebook_groups:';
const GROUP_ORDER_STORAGE_PREFIX = 'st_fluent_lorebook_group_order:';

export function getGroupStorageKey(bookName: string): string {
  return `${DISPLAY_GROUP_STORAGE_PREFIX}${encodeURIComponent(bookName.trim())}`;
}

export function getLegacyGroupStorageKey(bookName: string): string {
  return `${LEGACY_GROUP_STORAGE_PREFIX}${encodeURIComponent(bookName.trim())}`;
}

export function getGroupOrderStorageKey(bookName: string): string {
  return `${GROUP_ORDER_STORAGE_PREFIX}${encodeURIComponent(bookName.trim())}`;
}

export function loadLastScope(): BookScopeFilter {
  try {
    const s = hostStorage.getItem(LAST_SCOPE_STORAGE_KEY) as BookScopeFilter;
    if (s && ['all', 'character', 'chat', 'global'].includes(s)) {
      return s;
    }
  } catch {
    /* ignore */
  }
  return 'all';
}

export function saveLastScope(scope: BookScopeFilter): void {
  try {
    hostStorage.setItem(LAST_SCOPE_STORAGE_KEY, scope);
  } catch {
    /* ignore */
  }
}

export function loadLastBook(): string | null {
  try {
    return hostStorage.getItem(LAST_BOOK_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveLastBook(name: string): void {
  try {
    hostStorage.setItem(LAST_BOOK_STORAGE_KEY, name);
  } catch {
    /* ignore */
  }
}

export function loadScopeBooks(): Record<BookScopeFilter, string> {
  try {
    const raw = hostStorage.getItem(SCOPE_BOOKS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        all: parsed.all || '',
        character: parsed.character || '',
        chat: parsed.chat || '',
        global: parsed.global || '',
      };
    }
  } catch {
    /* ignore */
  }
  return { all: '', character: '', chat: '', global: '' };
}

export function saveScopeBooks(scopeBooks: Record<BookScopeFilter, string>): void {
  try {
    hostStorage.setItem(SCOPE_BOOKS_STORAGE_KEY, JSON.stringify(scopeBooks));
  } catch (err) {
    console.error('[Lorebook] saveScopeBooks error:', err);
  }
}

export function loadBookSortOrders(): Record<string, SortOrder> {
  try {
    const raw = hostStorage.getItem(BOOK_SORT_STORAGE_KEY);
    if (raw) return JSON.parse(raw) || {};
  } catch {
    /* ignore */
  }
  return {};
}

export function saveBookSortOrders(map: Record<string, SortOrder>): void {
  try {
    hostStorage.setItem(BOOK_SORT_STORAGE_KEY, JSON.stringify(map));
  } catch (err) {
    console.error('[Lorebook] saveBookSortOrders error:', err);
  }
}

export function loadSortOrder(): SortOrder {
  try {
    return (hostStorage.getItem(SORT_STORAGE_KEY) as SortOrder) || 'order_asc';
  } catch {
    return 'order_asc';
  }
}

export function saveGlobalSortOrder(sort: SortOrder): void {
  try {
    hostStorage.setItem(SORT_STORAGE_KEY, sort);
  } catch {
    /* ignore */
  }
}

export function getBookSortOrder(bookName: string): SortOrder {
  if (!bookName) return loadSortOrder();
  const map = loadBookSortOrders();
  return map[bookName] || loadSortOrder();
}

export function setBookSortOrder(bookName: string, sort: SortOrder): void {
  if (!bookName) return;
  const map = loadBookSortOrders();
  map[bookName] = sort;
  saveBookSortOrders(map);
}

export function loadInitialSortOrder(): SortOrder {
  try {
    const lastBook = hostStorage.getItem(LAST_BOOK_STORAGE_KEY);
    if (lastBook) {
      const bookSort = getBookSortOrder(lastBook);
      if (bookSort) return bookSort;
    }
  } catch {
    /* ignore */
  }
  return loadSortOrder();
}

export function saveGroupOrderStorage(bookName: string, order: string[]): void {
  if (!bookName) return;
  try {
    hostStorage.setItem(getGroupOrderStorageKey(bookName), JSON.stringify(order));
  } catch (err) {
    console.error('[Lorebook] saveGroupOrderStorage error:', err);
  }
}

export function loadGroupOrderStorage(bookName: string): string[] {
  if (!bookName) return [];
  try {
    const raw = hostStorage.getItem(getGroupOrderStorageKey(bookName));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((g): g is string => typeof g === 'string' && Boolean(g)) : [];
  } catch {
    return [];
  }
}

export function saveGroupStorage(bookName: string, data: WorldInfoData | null): void {
  if (!bookName || !data?.entries) return;
  try {
    const map: Record<number, string> = {};
    for (const [uidStr, entry] of Object.entries(data.entries)) {
      const grp = (entry.display_group || (entry as any).extensions?.display_group || '').trim();
      if (grp) {
        map[Number(uidStr)] = grp;
      }
    }
    hostStorage.setItem(getGroupStorageKey(bookName), JSON.stringify(map));
  } catch (err) {
    console.error('[Lorebook] saveGroupStorage error:', err);
  }
}

export function loadGroupStorage(bookName: string): Record<number, string> {
  if (!bookName) return {};
  try {
    const raw = hostStorage.getItem(getGroupStorageKey(bookName)) || hostStorage.getItem(getLegacyGroupStorageKey(bookName));
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

export function removeBookLocalMeta(bookName: string): void {
  try {
    hostStorage.removeItem(getGroupStorageKey(bookName));
    hostStorage.removeItem(getGroupOrderStorageKey(bookName));
  } catch {
    /* ignore */
  }
}
