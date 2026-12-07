import { reactive, ref, computed, watch } from 'vue';
import {
  fetchWorldBookList,
  fetchWorldBookData,
  fetchWorldBookRawJson,
  getHostWorldInfo,
  runWithConcurrency,
  saveWorldBookData,
  createNewWorldBook,
  deleteWorldBook,
  batchDeleteWorldBooks,
  importWorldBookFromJson,
  syncHostWorldInfoList,
  renameWorldBook,
  getBoundWorldBooks,
  setCharacterPrimaryWorldBook,
  setCharacterAuxWorldBook,
  setChatWorldBook,
  setGlobalWorldBook,
  getCachedWorldBookData,
  createEntryTemplate,
  getFreeUid,
  type WorldInfoData,
  type WorldInfoEntry,
  type BoundWorldBooks,
} from '@/api/lorebook';
import { host, doc, createHostAbortController } from '@/st/host';
import {
  loadSnapshots,
  createSnapshot,
  deleteSnapshot,
  applySnapshot,
  overwriteSnapshot,
  compareSnapshot,
  type WorldBookSnapshot,
  type SnapshotDiff,
} from '@/api/snapshots';
import {
  fetchLastActivation,
  listenActivations,
  type WorldInfoActivationBatch,
} from '@/api/activation';
import { createZipBlob } from '@/api/zip';
import { toast } from '@/st/toast';
import { ui, onAppClose } from '@/state/ui';
import { recordAction } from '@/state/history';

export type { WorldBookSnapshot, SnapshotDiff } from '@/api/snapshots';
export type { WorldInfoActivationBatch, WorldInfoActivationEntry } from '@/api/activation';

export type FilterType = 'all' | 'enabled' | 'disabled' | 'constant' | 'vectorized';
export type FontSize = 'sm' | 'md' | 'lg';
export type WorldBookTab = 'entries' | 'groups' | 'snapshots' | 'monitor';
export type BookScopeFilter = 'all' | 'character' | 'chat' | 'global';

export interface EntryGroup {
  name: string;
  entries: WorldInfoEntry[];
  enabledCount: number;
  totalCount: number;
  allEnabled: boolean;
}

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

const LAST_BOOK_STORAGE_KEY = 'st_fluent_lorebook.last_book';
const SCOPE_BOOKS_STORAGE_KEY = 'st_fluent_lorebook.scope_books';
const LAST_SCOPE_STORAGE_KEY = 'st_fluent_lorebook.last_scope';
const SORT_STORAGE_KEY = 'st_fluent_lorebook.sort_order';

function loadLastScope(): BookScopeFilter {
  try {
    const s = localStorage.getItem(LAST_SCOPE_STORAGE_KEY) as BookScopeFilter;
    if (s && ['all', 'character', 'chat', 'global'].includes(s)) {
      return s;
    }
  } catch {}
  return 'all';
}

function loadScopeBooks(): Record<BookScopeFilter, string> {
  try {
    const raw = localStorage.getItem(SCOPE_BOOKS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        all: parsed.all || '',
        character: parsed.character || '',
        chat: parsed.chat || '',
        global: parsed.global || '',
      };
    }
  } catch {}
  return { all: '', character: '', chat: '', global: '' };
}

export function saveScopeBooks(scopeBooks: Record<BookScopeFilter, string>): void {
  try {
    localStorage.setItem(SCOPE_BOOKS_STORAGE_KEY, JSON.stringify(scopeBooks));
  } catch (err) {
    console.error('[Lorebook] saveScopeBooks error:', err);
  }
}

const BOOK_SORT_STORAGE_KEY = 'st_fluent_lorebook.book_sort_orders';

export function loadBookSortOrders(): Record<string, SortOrder> {
  try {
    const raw = localStorage.getItem(BOOK_SORT_STORAGE_KEY);
    if (raw) return JSON.parse(raw) || {};
  } catch {}
  return {};
}

export function saveBookSortOrders(map: Record<string, SortOrder>): void {
  try {
    localStorage.setItem(BOOK_SORT_STORAGE_KEY, JSON.stringify(map));
  } catch (err) {
    console.error('[Lorebook] saveBookSortOrders error:', err);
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

function loadSortOrder(): SortOrder {
  try {
    return (localStorage.getItem(SORT_STORAGE_KEY) as SortOrder) || 'order_asc';
  } catch {
    return 'order_asc';
  }
}

function loadInitialSortOrder(): SortOrder {
  try {
    const lastBook = localStorage.getItem(LAST_BOOK_STORAGE_KEY);
    if (lastBook) {
      const bookSort = getBookSortOrder(lastBook);
      if (bookSort) return bookSort;
    }
  } catch {}
  return loadSortOrder();
}

const DISPLAY_GROUP_STORAGE_PREFIX = 'st_fluent_lorebook_display_groups:';
const LEGACY_GROUP_STORAGE_PREFIX = 'st_fluent_lorebook_groups:';
const GROUP_ORDER_STORAGE_PREFIX = 'st_fluent_lorebook_group_order:';

function getGroupStorageKey(bookName: string): string {
  return `${DISPLAY_GROUP_STORAGE_PREFIX}${encodeURIComponent(bookName.trim())}`;
}

function getLegacyGroupStorageKey(bookName: string): string {
  return `${LEGACY_GROUP_STORAGE_PREFIX}${encodeURIComponent(bookName.trim())}`;
}

function getGroupOrderStorageKey(bookName: string): string {
  return `${GROUP_ORDER_STORAGE_PREFIX}${encodeURIComponent(bookName.trim())}`;
}

export function saveGroupOrderStorage(bookName: string, order: string[]): void {
  if (!bookName) return;
  try {
    localStorage.setItem(getGroupOrderStorageKey(bookName), JSON.stringify(order));
  } catch (err) {
    console.error('[Lorebook] saveGroupOrderStorage error:', err);
  }
}

export function loadGroupOrderStorage(bookName: string): string[] {
  if (!bookName) return [];
  try {
    const raw = localStorage.getItem(getGroupOrderStorageKey(bookName));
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
    localStorage.setItem(getGroupStorageKey(bookName), JSON.stringify(map));
  } catch (err) {
    console.error('[Lorebook] saveGroupStorage error:', err);
  }
}

export function loadGroupStorage(bookName: string): Record<number, string> {
  if (!bookName) return {};
  try {
    const raw = localStorage.getItem(getGroupStorageKey(bookName)) || localStorage.getItem(getLegacyGroupStorageKey(bookName));
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

export const lorebookState = reactive({
  books: [] as string[],
  currentBook: '' as string,
  bookData: null as WorldInfoData | null,
  activeUid: null as number | null,
  searchQuery: '',
  filterType: 'all' as FilterType,
  sortOrder: loadInitialSortOrder() as SortOrder,
  activeTab: 'entries' as WorldBookTab,
  bookScope: loadLastScope() as BookScopeFilter,
  scopeBooks: loadScopeBooks() as Record<BookScopeFilter, string>,
  boundBooks: {
    character: [],
    characterPrimary: '',
    characterAux: [],
    chat: [],
    global: [],
    hasCharacter: false,
    characterName: '',
    hasChat: false,
  } as BoundWorldBooks,
  groupOrder: [] as string[],
  expandedGroups: {} as Record<string, boolean>,
  snapshots: [] as WorldBookSnapshot[],
  lastActivationBatch: null as WorldInfoActivationBatch | null,
  isBatchMode: false,
  isRangeMode: false,
  lastSelectedUid: null as number | null,
  selectedUids: [] as number[],
  isLoadingBooks: false,
  isLoadingData: false,
  isSaving: false,
  isDirty: false,
  lastSavedTime: null as string | null,
  saveFeedback: null as 'saving' | 'saved' | 'error' | null,
  fontSize: 'md' as FontSize,
  zenMode: false,
  showAdvanced: false,
  viewMode: 'list' as 'list' | 'editor',
  savedScrollTop: 0,
});

watch(
  () => ui.showVectorized,
  show => {
    if (!show && lorebookState.filterType === 'vectorized') {
      lorebookState.filterType = 'all';
    }
  },
);

watch(
  () => lorebookState.sortOrder,
  val => {
    try {
      localStorage.setItem(SORT_STORAGE_KEY, val);
      if (lorebookState.currentBook) {
        setBookSortOrder(lorebookState.currentBook, val);
      }
    } catch {
      /* ignore */
    }
  },
);

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let editorFlushCallback: (() => void) | null = null;

export function registerEditorFlush(fn: () => void): void {
  editorFlushCallback = fn;
}

export function unregisterEditorFlush(): void {
  editorFlushCallback = null;
}

// 当用户关闭/收起拓展面板时，先冲刷编辑器未落盘内容，若有脏数据立即强制落盘并热同步至酒馆
onAppClose(() => {
  if (editorFlushCallback) {
    try {
      editorFlushCallback();
    } catch (err) {
      console.warn('[Lorebook] editorFlushCallback error on app close:', err);
    }
  }
  if (lorebookState.isDirty || lorebookState.isSaving) {
    void saveImmediately(false);
  }
  if (lorebookState.viewMode === 'editor') {
    lorebookState.viewMode = 'list';
  }
});

// 监听面板显隐：当面板被关闭时，双保险确保任何未保存内容落盘，并重置编辑态回列表
watch(
  () => ui.open,
  isOpen => {
    if (!isOpen) {
      if (editorFlushCallback) {
        try {
          editorFlushCallback();
        } catch {
          /* ignore */
        }
      }
      if (lorebookState.isDirty || lorebookState.isSaving) {
        void saveImmediately(false);
      }
      if (lorebookState.viewMode === 'editor') {
        lorebookState.viewMode = 'list';
      }
    }
  },
);

// 浏览器切后台或页面关闭时的多层安全落盘保障（统一由 AbortController 管理以便热重载彻底卸载）
let lifecycleAbort: AbortController | null = null;

if (typeof host !== 'undefined' && host && doc) {
  lifecycleAbort = createHostAbortController();
  const signal = lifecycleAbort.signal;

  host.addEventListener(
    'beforeunload',
    () => {
      if (editorFlushCallback) {
        try {
          editorFlushCallback();
        } catch {
          /* ignore */
        }
      }
      if (lorebookState.isDirty && lorebookState.currentBook && lorebookState.bookData) {
        void saveImmediately(false);
      }
    },
    { signal },
  );

  doc.addEventListener(
    'visibilitychange',
    () => {
      if (doc.visibilityState === 'hidden') {
        if (editorFlushCallback) {
          try {
            editorFlushCallback();
          } catch {
            /* ignore */
          }
        }
        if (lorebookState.isDirty) {
          void saveImmediately(false);
        }
      }
    },
    { signal },
  );
}

export function disposeLorebookListeners(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  lifecycleAbort?.abort();
  lifecycleAbort = null;
}

export const activeEntry = computed<WorldInfoEntry | null>(() => {
  if (!lorebookState.bookData || lorebookState.activeUid === null) return null;
  return lorebookState.bookData.entries[lorebookState.activeUid] ?? null;
});

/**
 * 估算文本 Token 数（中英混合权重：中文 ×0.8 + 非中文 ×0.25）
 */
export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fa5) cjk++;
  }
  const nonCjk = text.length - cjk;
  return Math.ceil(cjk * 0.8 + nonCjk * 0.25);
}

/**
 * 计算单条上轮激活条目的字符数与预估 Token
 */
export function getActivationEntryStats(actEntry: {
  world: string;
  uid: string | number;
  content?: string;
  tokens?: number;
}): { chars: number; tokens: number } {
  let text = actEntry.content;
  if (typeof text !== 'string') {
    const numUid = Number(actEntry.uid);
    if (actEntry.world === lorebookState.currentBook && lorebookState.bookData?.entries[numUid]) {
      text = lorebookState.bookData.entries[numUid].content || '';
    }
  }
  if (typeof text === 'string') {
    return {
      chars: text.length,
      tokens: typeof actEntry.tokens === 'number' ? actEntry.tokens : estimateTextTokens(text),
    };
  }
  return {
    chars: 0,
    tokens: typeof actEntry.tokens === 'number' ? actEntry.tokens : 0,
  };
}

export const filteredEntries = computed<WorldInfoEntry[]>(() => {
  if (!lorebookState.bookData) return [];
  const list = Object.values(lorebookState.bookData.entries);

  // 排序实现（对齐 SillyTavern 原生规则）
  list.sort((a, b) => {
    let res = 0;
    switch (lorebookState.sortOrder) {
      case 'priority': {
        const valA = a.disable ? 3 : a.constant ? 0 : a.vectorized ? 1 : 2;
        const valB = b.disable ? 3 : b.constant ? 0 : b.vectorized ? 1 : 2;
        res = valA - valB;
        break;
      }
      case 'custom': {
        res = (a.displayIndex ?? 0) - (b.displayIndex ?? 0);
        break;
      }
      case 'title_asc': {
        res = (a.comment || '').localeCompare(b.comment || '');
        break;
      }
      case 'title_desc': {
        res = (b.comment || '').localeCompare(a.comment || '');
        break;
      }
      case 'token_asc': {
        res = estimateTextTokens(a.content || '') - estimateTextTokens(b.content || '');
        break;
      }
      case 'token_desc': {
        res = estimateTextTokens(b.content || '') - estimateTextTokens(a.content || '');
        break;
      }
      case 'depth_asc': {
        res = (a.depth ?? 4) - (b.depth ?? 4);
        break;
      }
      case 'depth_desc': {
        res = (b.depth ?? 4) - (a.depth ?? 4);
        break;
      }
      case 'order_asc': {
        res = (a.order ?? 100) - (b.order ?? 100);
        break;
      }
      case 'order_desc': {
        res = (b.order ?? 100) - (a.order ?? 100);
        break;
      }
      case 'uid_asc': {
        res = a.uid - b.uid;
        break;
      }
      case 'uid_desc': {
        res = b.uid - a.uid;
        break;
      }
      case 'prob_asc': {
        res = (a.probability ?? 100) - (b.probability ?? 100);
        break;
      }
      case 'prob_desc': {
        res = (b.probability ?? 100) - (a.probability ?? 100);
        break;
      }
    }
    // 次级排序：按顺序正序与 UID
    return res || (a.order ?? 100) - (b.order ?? 100) || a.uid - b.uid;
  });

  const query = lorebookState.searchQuery.trim().toLowerCase();
  const filter = lorebookState.filterType;

  return list.filter(entry => {
    // 状态与策略过滤
    if (filter === 'enabled' && entry.disable) return false;
    if (filter === 'disabled' && !entry.disable) return false;
    if (filter === 'constant' && !entry.constant) return false;
    if (filter === 'vectorized' && !entry.vectorized) return false;

    // 关键词/内容搜索
    if (!query) return true;
    const commentMatch = (entry.comment || '').toLowerCase().includes(query);
    const contentMatch = (entry.content || '').toLowerCase().includes(query);
    const keyMatch = (entry.key || []).some(k => k.toLowerCase().includes(query));
    const secKeyMatch = (entry.keysecondary || []).some(k => k.toLowerCase().includes(query));
    const groupMatch = (entry.display_group || '').toLowerCase().includes(query);

    return commentMatch || contentMatch || keyMatch || secKeyMatch || groupMatch;
  });
});

/**
 * 获取指定范围下的世界书列表
 */
export function getBooksForScope(scope: BookScopeFilter): string[] {
  if (scope === 'all') return lorebookState.books;
  const bound = lorebookState.boundBooks;
  if (scope === 'character') return lorebookState.books.filter(b => bound.character.includes(b));
  if (scope === 'chat') return lorebookState.books.filter(b => bound.chat.includes(b));
  if (scope === 'global') return lorebookState.books.filter(b => bound.global.includes(b));
  return lorebookState.books;
}

/**
 * 根据绑定范围过滤显示的世界书列表
 */
export const filteredBooks = computed<string[]>(() => {
  return getBooksForScope(lorebookState.bookScope);
});

/**
 * 切换世界书分类范围（全部/角色卡/当前会话/全局），并自动恢复该分类下记录的世界书
 */
export async function switchBookScope(scope: BookScopeFilter): Promise<void> {
  lorebookState.bookScope = scope;
  try {
    localStorage.setItem(LAST_SCOPE_STORAGE_KEY, scope);
  } catch {}
  refreshBoundBooks();

  const available = getBooksForScope(scope);
  const remembered = lorebookState.scopeBooks[scope];

  let target = '';
  if (remembered && available.includes(remembered)) {
    target = remembered;
  } else if (available.length > 0) {
    target = available[0];
  }

  if (target) {
    lorebookState.scopeBooks[scope] = target;
    saveScopeBooks(lorebookState.scopeBooks);
    if (target !== lorebookState.currentBook || !lorebookState.bookData) {
      await selectWorldBook(target);
    }
  } else {
    if (lorebookState.isDirty && lorebookState.currentBook) {
      await saveImmediately(false);
    }
    lorebookState.currentBook = '';
    lorebookState.bookData = null;
    lorebookState.activeUid = null;
  }
}

/**
 * 计算条目分组列表（仅影响显示，不污染底层逻辑，支持按分组自定义顺序排序）
 */
export const entryGroups = computed<EntryGroup[]>(() => {
  if (!lorebookState.bookData) return [];
  const entries = filteredEntries.value;
  const map: Record<string, WorldInfoEntry[]> = {};

  for (const entry of entries) {
    const grp = (entry.display_group || (entry as any).extensions?.display_group || '').trim() || '未分组';
    if (!map[grp]) map[grp] = [];
    map[grp].push(entry);
  }

  const orderList = lorebookState.groupOrder;
  const keys = Object.keys(map).sort((a, b) => {
    const idxA = orderList.indexOf(a);
    const idxB = orderList.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    if (a === '未分组') return 1;
    if (b === '未分组') return -1;
    return a.localeCompare(b);
  });

  return keys.map(name => {
    const list = map[name];
    const totalCount = list.length;
    const enabledCount = list.filter(e => !e.disable).length;
    return {
      name,
      entries: list,
      enabledCount,
      totalCount,
      allEnabled: totalCount > 0 && enabledCount === totalCount,
    };
  });
});

/**
 * 世界书数据与趣味统计（仅统计当前已启用词条与上一轮实际注入词条）
 */
export const bookStats = computed(() => {
  if (lorebookState.activeTab !== 'monitor' || !lorebookState.bookData) {
    return {
      totalEntries: 0,
      activeEntries: 0,
      enabledChars: 0,
      enabledTokens: 0,
      constantChars: 0,
      constantTokens: 0,
      activatedCount: 0,
      activatedChars: 0,
      activatedTokens: 0,
      constantCount: 0,
      selectiveCount: 0,
      vectorizedCount: 0,
      groupCount: 0,
    };
  }

  const entries = Object.values(lorebookState.bookData.entries);
  let enabledChars = 0;
  let enabledTokens = 0;
  let constantChars = 0;
  let constantTokens = 0;
  let activeEntries = 0;
  let constantCount = 0;
  let selectiveCount = 0;
  let vectorizedCount = 0;
  const groups = new Set<string>();

  for (const e of entries) {
    if (!e.disable) {
      const content = e.content || '';
      const tk = estimateTextTokens(content);
      activeEntries++;
      enabledChars += content.length;
      enabledTokens += tk;
      if (e.constant) {
        constantCount++;
        constantChars += content.length;
        constantTokens += tk;
      } else if (e.vectorized) {
        vectorizedCount++;
      } else {
        selectiveCount++;
      }
    }
    const grp = (e.display_group || (e as any).extensions?.display_group || '').trim();
    if (grp) groups.add(grp);
  }

  const actEntries = lorebookState.lastActivationBatch?.entries || [];
  let activatedChars = 0;
  let activatedTokens = 0;
  for (const ae of actEntries) {
    const s = getActivationEntryStats(ae);
    activatedChars += s.chars;
    activatedTokens += s.tokens;
  }

  return {
    totalEntries: entries.length,
    activeEntries,
    enabledChars,
    enabledTokens,
    constantChars,
    constantTokens,
    activatedCount: actEntries.length,
    activatedChars,
    activatedTokens,
    constantCount,
    selectiveCount,
    vectorizedCount,
    groupCount: groups.size,
  };
});

/**
 * 刷新绑定世界书信息
 */
export function refreshBoundBooks(): void {
  try {
    lorebookState.boundBooks = getBoundWorldBooks();
  } catch (err) {
    console.debug('[Lorebook] refreshBoundBooks error:', err);
  }
}

/**
 * 加载世界书列表
 */
export async function loadWorldBooks(forceReloadCurrent = false): Promise<void> {
  lorebookState.isLoadingBooks = true;
  refreshBoundBooks();
  try {
    const list = await fetchWorldBookList(forceReloadCurrent);
    lorebookState.books = list;

    // 根据当前范围决定目标书
    const currentScope = lorebookState.bookScope;
    const available = getBooksForScope(currentScope);
    const rememberedScopeBook = lorebookState.scopeBooks[currentScope];
    const lastGlobalBook = localStorage.getItem(LAST_BOOK_STORAGE_KEY);

    let target = '';
    if (rememberedScopeBook && available.includes(rememberedScopeBook)) {
      target = rememberedScopeBook;
    } else if (lorebookState.currentBook && available.includes(lorebookState.currentBook)) {
      target = lorebookState.currentBook;
    } else if (lastGlobalBook && available.includes(lastGlobalBook)) {
      target = lastGlobalBook;
    } else if (available.length > 0) {
      target = available[0];
    }

    if (target) {
      lorebookState.scopeBooks[currentScope] = target;
      saveScopeBooks(lorebookState.scopeBooks);
      if (!lorebookState.currentBook || !list.includes(lorebookState.currentBook) || target !== lorebookState.currentBook || forceReloadCurrent) {
        await selectWorldBook(target, forceReloadCurrent, forceReloadCurrent);
      }
    } else {
      lorebookState.currentBook = '';
      lorebookState.bookData = null;
      lorebookState.activeUid = null;
    }
  } finally {
    lorebookState.isLoadingBooks = false;
  }
}

function applyWorldBookData(data: WorldInfoData, name: string, keepActiveUid: boolean, prevActiveUid: number | null): void {
  const localGroups = loadGroupStorage(name);
  for (const [uidStr, entry] of Object.entries(data.entries)) {
    const uid = Number(uidStr);
    if (!entry.extensions) entry.extensions = {};

    const extDisplayGroup = (entry.extensions as any).display_group;
    const localGrp = localGroups[uid];
    const extLegacyGroup = (entry.extensions as any).group;

    // 1. 提取 UI 专属分组 (纯前端视图归类)
    let displayGroup = (extDisplayGroup || localGrp || '').trim();

    // 2. 兼容历史版本：如果之前将 UI 分组写在 extensions.group 中
    if (!displayGroup && extLegacyGroup) {
      displayGroup = String(extLegacyGroup).trim();
    }

    // 3. 核心修复 bug：清除误设到酒馆原生 inclusion group 中的互斥分组！
    // 之前本扩展误将 displayGroup 赋值给了 entry.group，导致酒馆后台注入时执行同组仅随机发一条的互斥逻辑。
    // 如果 entry.group 与 displayGroup 相同，或者本地存储与旧拓展写入导致 entry.group 变成了该分组名，立即将其从 entry.group 解除！
    if (displayGroup && (entry.group === displayGroup || extLegacyGroup === displayGroup)) {
      entry.group = '';
      if ((entry.extensions as any).group) {
        delete (entry.extensions as any).group;
      }
    } else if (!displayGroup && entry.group && localGrp && entry.group === localGrp) {
      displayGroup = entry.group;
      entry.group = '';
      if ((entry.extensions as any).group) {
        delete (entry.extensions as any).group;
      }
    }

    entry.display_group = displayGroup;
    (entry.extensions as any).display_group = displayGroup;
  }
  lorebookState.bookData = data;
  const extSort = (data as any).extensions?.sort_order;
  if (extSort && typeof extSort === 'string') {
    setBookSortOrder(name, extSort as SortOrder);
    if (lorebookState.currentBook === name && lorebookState.sortOrder !== extSort) {
      lorebookState.sortOrder = extSort as SortOrder;
    }
  }
  const extGroupOrder = (data as any).extensions?.display_group_order;
  const localGroupOrder = loadGroupOrderStorage(name);
  if (Array.isArray(extGroupOrder) && extGroupOrder.length > 0) {
    lorebookState.groupOrder = extGroupOrder.filter((g): g is string => typeof g === 'string' && Boolean(g));
    saveGroupOrderStorage(name, lorebookState.groupOrder);
  } else {
    lorebookState.groupOrder = localGroupOrder;
  }
  const uids = Object.keys(data.entries).map(Number);
  if (keepActiveUid && prevActiveUid !== null && uids.includes(prevActiveUid)) {
    lorebookState.activeUid = prevActiveUid;
  } else if (lorebookState.viewMode === 'editor' && uids.length > 0) {
    lorebookState.activeUid = uids[0];
  } else {
    lorebookState.activeUid = null;
  }
}

/**
 * 切换或重载选中的世界书（支持内存即时呈现，避免卸载DOM与滚动跳动）
 */
export async function selectWorldBook(name: string, keepActiveUid = false, forceReload = false): Promise<void> {
  if (!name) return;

  // 1. 如果已处于当前世界书且已有数据，且非强制重载，则直接刷新绑定与快照后返回，0ms即时响应
  if (!forceReload && lorebookState.currentBook === name && lorebookState.bookData) {
    refreshBoundBooks();
    refreshSnapshots();
    return;
  }

  // 2. 如果切换到了另一本书，且当前书有未保存脏数据，必须先静默安全存盘！
  if (lorebookState.isDirty && lorebookState.currentBook && lorebookState.currentBook !== name) {
    await saveImmediately(false);
  }

  const prevActiveUid = lorebookState.activeUid;
  lorebookState.currentBook = name;
  lorebookState.scopeBooks[lorebookState.bookScope] = name;
  saveScopeBooks(lorebookState.scopeBooks);
  localStorage.setItem(LAST_BOOK_STORAGE_KEY, name);

  // 恢复该世界书绑定的条目显示方式（排序）
  const boundSort = getBookSortOrder(name);
  if (lorebookState.sortOrder !== boundSort) {
    lorebookState.sortOrder = boundSort;
  }

  if (!keepActiveUid) {
    lorebookState.activeUid = null;
  }
  lorebookState.isDirty = false;
  lorebookState.isBatchMode = false;
  lorebookState.selectedUids = [];
  refreshSnapshots();
  refreshBoundBooks();

  // 3. 仅在首次无任何数据时才展示全局加载态，避免已有列表被反复清空造成视觉跳动
  if (!lorebookState.bookData) {
    lorebookState.isLoadingData = true;
  }

  try {
    const data = await fetchWorldBookData(name, forceReload);
    if (data) {
      applyWorldBookData(data, name, keepActiveUid, prevActiveUid);
    }
  } finally {
    lorebookState.isLoadingData = false;
  }
}

/**
 * 选中并打开词条（进入编辑器）
 */
export function openEntry(uid: number): void {
  lorebookState.activeUid = uid;
  lorebookState.viewMode = 'editor';
}

/**
 * 关闭编辑器（返回列表）
 */
export function closeEditor(): void {
  if (editorFlushCallback) {
    try {
      editorFlushCallback();
    } catch (err) {
      console.warn('[Lorebook] editorFlushCallback error in closeEditor:', err);
    }
  }
  if (lorebookState.isDirty || lorebookState.isSaving) {
    void saveImmediately(true);
  }
  lorebookState.viewMode = 'list';
}

/**
 * 切换选中的词条
 */
export function selectEntry(uid: number): void {
  lorebookState.activeUid = uid;
}

/**
 * 快速创建新词条并进入编辑
 */
export function addNewEntry(): WorldInfoEntry | null {
  if (!lorebookState.bookData) return null;
  const newUid = getFreeUid(lorebookState.bookData);
  const entry = createEntryTemplate(newUid);

  // 确保新词条所属分组被展开可见
  const grp = (entry.display_group || '').trim() || '未分组';
  lorebookState.expandedGroups[grp] = true;

  // 清除搜索和过滤条件，防止新建词条被筛选器隐藏
  lorebookState.searchQuery = '';
  lorebookState.filterType = 'all';

  lorebookState.bookData.entries[newUid] = entry;
  lorebookState.activeUid = newUid;
  lorebookState.viewMode = 'editor';
  markDirty();
  void saveImmediately();
  recordAction(`新建词条 [${entry.comment || '#' + newUid}]`, () => {
    if (!lorebookState.bookData?.entries[newUid]) return;
    delete lorebookState.bookData.entries[newUid];
    if (lorebookState.activeUid === newUid) {
      const remaining = Object.keys(lorebookState.bookData.entries).map(Number);
      lorebookState.activeUid = remaining.length > 0 ? remaining[0] : null;
    }
    markDirty();
    void saveImmediately();
    toast(`已撤回新建词条 #${newUid}`, 'info');
  });
  return entry;
}

/**
 * 复制词条
 */
export function duplicateEntry(uid: number): WorldInfoEntry | null {
  if (!lorebookState.bookData) return null;
  const src = lorebookState.bookData.entries[uid];
  if (!src) return null;

  const newUid = getFreeUid(lorebookState.bookData);
  const cloned: WorldInfoEntry = {
    ...JSON.parse(JSON.stringify(src)),
    uid: newUid,
    comment: `${src.comment || '词条'}_副本`,
  };

  // 确保副本所属分组展开可见
  const grp = (cloned.display_group || '').trim() || '未分组';
  lorebookState.expandedGroups[grp] = true;

  // 清除搜索和过滤条件，防止复制后的词条被过滤隐藏
  lorebookState.searchQuery = '';
  lorebookState.filterType = 'all';

  lorebookState.bookData.entries[newUid] = cloned;
  lorebookState.activeUid = newUid;
  markDirty();
  void saveImmediately();
  toast(`已成功复制词条副本 #${newUid}`, 'success');
  recordAction(`复制词条 [${src.comment || '#' + uid}] -> #${newUid}`, () => {
    if (!lorebookState.bookData?.entries[newUid]) return;
    delete lorebookState.bookData.entries[newUid];
    markDirty();
    void saveImmediately();
    toast(`已撤回复制词条 #${newUid}`, 'info');
  });
  return cloned;
}

/**
 * 删除词条
 */
export function removeEntry(uid: number): void {
  if (!lorebookState.bookData) return;
  const entry = lorebookState.bookData.entries[uid];
  if (!entry) return;
  const backup = JSON.parse(JSON.stringify(entry));
  delete lorebookState.bookData.entries[uid];

  if (lorebookState.activeUid === uid) {
    const remaining = Object.keys(lorebookState.bookData.entries).map(Number);
    lorebookState.activeUid = remaining.length > 0 ? remaining[0] : null;
  }
  markDirty();
  void saveImmediately();
  toast(`已删除词条 #${uid}`, 'info');
  recordAction(`删除词条 [${backup.comment || '#' + uid}]`, () => {
    if (!lorebookState.bookData) return;
    lorebookState.bookData.entries[uid] = backup;
    markDirty();
    void saveImmediately();
    toast(`已恢复词条 [${backup.comment || '#' + uid}]`, 'success');
  });
}

/**
 * 设置词条激活策略（绿灯/蓝灯/紫灯）
 */
export function setEntryStrategy(uid: number, strategy: 'green' | 'blue' | 'purple'): void {
  if (!lorebookState.bookData) return;
  const entry = lorebookState.bookData.entries[uid];
  if (!entry) return;
  const prevConst = entry.constant;
  const prevVect = entry.vectorized;

  if (strategy === 'green') {
    entry.constant = false;
    entry.vectorized = false;
  } else if (strategy === 'blue') {
    entry.constant = true;
    entry.vectorized = false;
  } else if (strategy === 'purple') {
    entry.constant = false;
    entry.vectorized = true;
  }
  markDirty();
  void saveImmediately();
  const label = strategy === 'green' ? '绿灯' : strategy === 'blue' ? '蓝灯' : '链接';
  recordAction(`将词条 [${entry.comment || '#' + uid}] 策略改为 ${label}`, () => {
    if (!lorebookState.bookData?.entries[uid]) return;
    lorebookState.bookData.entries[uid].constant = prevConst;
    lorebookState.bookData.entries[uid].vectorized = prevVect;
    markDirty();
    void saveImmediately();
    toast(`已撤回词条 [${entry.comment || '#' + uid}] 的策略变更`, 'info');
  });
}

/**
 * 循环切换词条激活策略：绿灯 (按词触发) -> 蓝灯 (常驻注入) -> 链接 (向量化/嵌入) -> 绿灯
 */
export function cycleEntryStrategy(uid: number): void {
  if (!lorebookState.bookData) return;
  const entry = lorebookState.bookData.entries[uid];
  if (!entry) return;
  if (!entry.constant && !entry.vectorized) {
    setEntryStrategy(uid, 'blue');
  } else if (entry.constant && !entry.vectorized) {
    if (ui.showVectorized) {
      setEntryStrategy(uid, 'purple');
    } else {
      setEntryStrategy(uid, 'green');
    }
  } else {
    setEntryStrategy(uid, 'green');
  }
}

/**
 * 循环切换词条状态（兼容性函数）
 */
export function cycleEntryStatus(uid: number): void {
  cycleEntryStrategy(uid);
}

/**
 * 切换词条启用/禁用状态
 */
export function toggleEntryDisable(uid: number): void {
  if (!lorebookState.bookData) return;
  const entry = lorebookState.bookData.entries[uid];
  if (entry) {
    const prev = entry.disable;
    entry.disable = !prev;
    markDirty();
    void saveImmediately();
    recordAction(`${entry.disable ? '停用' : '启用'}词条 [${entry.comment || '#' + uid}]`, () => {
      if (!lorebookState.bookData?.entries[uid]) return;
      lorebookState.bookData.entries[uid].disable = prev;
      markDirty();
      void saveImmediately();
      toast(`已撤回词条 [${entry.comment || '#' + uid}] 的启停状态`, 'info');
    });
  }
}

/**
 * 标记脏状态并调度自动保存
 */
export function markDirty(): void {
  lorebookState.isDirty = true;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  // 仅在开启自动保存且为 idle 模式时在停笔后调度
  if (ui.autoSave && ui.autoSaveMode === 'idle') {
    const delay = typeof ui.autoSaveDelay === 'number' ? ui.autoSaveDelay : 3000;
    saveTimer = setTimeout(() => {
      void saveImmediately();
    }, delay);
  }
}

/**
 * 离开输入框/收起键盘时的离焦保存
 */
export function handleBlurSave(): void {
  if (ui.autoSave && ui.autoSaveMode === 'blur') {
    if (lorebookState.isDirty && !lorebookState.isSaving) {
      void saveImmediately(false);
    }
  }
}

let feedbackTimer: ReturnType<typeof setTimeout> | null = null;
let savePromise: Promise<boolean> | null = null;
let needsReSave = false;
let reSaveShowIndicator = false;

/**
 * 立即保存世界书（带并发串行队列保护与防竞态设计）
 */
export async function saveImmediately(showIndicator = true): Promise<boolean> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }

  // 1. 若编辑器中有尚未同步进响应式对象的脏输入，立即将其刷入正文再落盘
  if (editorFlushCallback) {
    try {
      editorFlushCallback();
    } catch (err) {
      console.warn('[Lorebook] editorFlushCallback error:', err);
    }
  }

  if (!lorebookState.currentBook || !lorebookState.bookData) {
    lorebookState.isDirty = false;
    return false;
  }

  if (showIndicator) {
    reSaveShowIndicator = true;
    if (feedbackTimer) {
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }
    lorebookState.saveFeedback = 'saving';
  }

  // 2. 若已有保存网络请求在传输中，标记 needsReSave 并复用Promise，绝不丢弃最新输入与并发请求
  if (savePromise) {
    needsReSave = true;
    return savePromise;
  }

  savePromise = (async () => {
    try {
      while (true) {
        needsReSave = false;
        lorebookState.isSaving = true;
        const currentShowIndicator = showIndicator || reSaveShowIndicator;
        reSaveShowIndicator = false;

        // 每次循环执行时再次冲刷可能刚刚输入的最新内容
        if (editorFlushCallback) {
          try {
            editorFlushCallback();
          } catch {
            /* ignore */
          }
        }

        for (const entry of Object.values(lorebookState.bookData!.entries)) {
          if (!entry.extensions) entry.extensions = {};
          if (entry.display_group !== undefined) {
            (entry.extensions as any).display_group = (entry.display_group || '').trim();
          }
          if (entry.group) {
            (entry.extensions as any).group = entry.group;
          } else if ((entry.extensions as any)?.group) {
            delete (entry.extensions as any).group;
          }
        }
        if (!lorebookState.bookData!.extensions) (lorebookState.bookData as any).extensions = {};
        (lorebookState.bookData as any).extensions.sort_order = lorebookState.sortOrder;
        if (lorebookState.groupOrder.length > 0) {
          (lorebookState.bookData as any).extensions.display_group_order = [...lorebookState.groupOrder];
        }
        saveGroupStorage(lorebookState.currentBook!, lorebookState.bookData!);
        saveGroupOrderStorage(lorebookState.currentBook!, lorebookState.groupOrder);

        const ok = await saveWorldBookData(lorebookState.currentBook!, lorebookState.bookData!);

        // 保存完成时，若保存期间没有产生新的修改：
        if (!needsReSave) {
          if (ok) {
            lorebookState.isDirty = false;
            const now = new Date();
            const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`;
            lorebookState.lastSavedTime = timeStr;

            if (currentShowIndicator) {
              lorebookState.saveFeedback = 'saved';
              feedbackTimer = setTimeout(() => {
                lorebookState.saveFeedback = null;
                feedbackTimer = null;
              }, 1800);
            }
          } else {
            if (currentShowIndicator) {
              lorebookState.saveFeedback = 'error';
              feedbackTimer = setTimeout(() => {
                lorebookState.saveFeedback = null;
                feedbackTimer = null;
              }, 2500);
            }
          }
          return ok;
        }
        // 如果在网络请求期间产生了新的排队修改，循环继续下一次保存
      }
    } finally {
      lorebookState.isSaving = false;
      savePromise = null;
    }
  })();

  return savePromise;
}

/**
 * 新建一本世界书
 */
export async function createBook(name: string): Promise<boolean> {
  const cleanName = name.trim();
  if (!cleanName) return false;
  const ok = await createNewWorldBook(cleanName);
  if (ok) {
    toast(`已成功创建世界书《${cleanName}》`, 'success');
    if (!lorebookState.books.includes(cleanName)) {
      lorebookState.books = [...lorebookState.books, cleanName].sort((a, b) => a.localeCompare(b));
    }
    await selectWorldBook(cleanName, false, false);
    void syncHostWorldInfoList();
  } else {
    toast('创建世界书失败，可能名称重名或非法', 'warning');
  }
  return ok;
}

/**
 * 删除当前选中的世界书
 */
export async function deleteCurrentBook(): Promise<boolean> {
  const name = lorebookState.currentBook;
  if (!name) return false;
  const ok = await deleteWorldBook(name, true);
  if (ok) {
    toast(`世界书《${name}》已删除`, 'info');
    lorebookState.books = lorebookState.books.filter(b => b !== name);
    for (const key of Object.keys(lorebookState.scopeBooks) as BookScopeFilter[]) {
      if (lorebookState.scopeBooks[key] === name) {
        lorebookState.scopeBooks[key] = '';
      }
    }
    saveScopeBooks(lorebookState.scopeBooks);
    const sortMap = loadBookSortOrders();
    delete sortMap[name];
    saveBookSortOrders(sortMap);
    try {
      localStorage.removeItem(getGroupStorageKey(name));
      localStorage.removeItem(getGroupOrderStorageKey(name));
    } catch {}
    lorebookState.currentBook = '';
    lorebookState.bookData = null;
    lorebookState.activeUid = null;
    lorebookState.groupOrder = [];
    await loadWorldBooks(false);
  } else {
    toast('删除失败', 'warning');
  }
  return ok;
}

/**
 * 重命名当前世界书
 */
export async function renameCurrentBook(newName: string): Promise<boolean> {
  const oldName = lorebookState.currentBook;
  if (!oldName || !lorebookState.bookData) return false;
  const cleanNew = newName.trim();
  if (!cleanNew || cleanNew === oldName) return false;

  const ok = await renameWorldBook(oldName, cleanNew, lorebookState.bookData);
  if (ok) {
    toast(`已成功重命名为《${cleanNew}》`, 'success');
    lorebookState.books = lorebookState.books
      .filter(b => b !== oldName && b !== cleanNew)
      .concat(cleanNew)
      .sort((a, b) => a.localeCompare(b));
    for (const key of Object.keys(lorebookState.scopeBooks) as BookScopeFilter[]) {
      if (lorebookState.scopeBooks[key] === oldName) {
        lorebookState.scopeBooks[key] = cleanNew;
      }
    }
    saveScopeBooks(lorebookState.scopeBooks);
    const sortMap = loadBookSortOrders();
    if (sortMap[oldName]) {
      sortMap[cleanNew] = sortMap[oldName];
      delete sortMap[oldName];
      saveBookSortOrders(sortMap);
    }
    const oldOrder = loadGroupOrderStorage(oldName);
    if (oldOrder.length > 0) {
      saveGroupOrderStorage(cleanNew, oldOrder);
    }
    try {
      localStorage.removeItem(getGroupOrderStorageKey(oldName));
    } catch {}
    await selectWorldBook(cleanNew, true, false);
  } else {
    toast('重命名失败，可能名称重名或非法', 'warning');
  }
  return ok;
}

/**
 * 绑定 / 解绑当前世界书为角色卡主世界书
 */
export async function toggleCharacterPrimaryBind(bookName?: string): Promise<boolean> {
  const target = bookName || lorebookState.currentBook;
  if (!target) return false;
  const prevPrimary = lorebookState.boundBooks.characterPrimary;
  const res = await setCharacterPrimaryWorldBook(target);
  refreshBoundBooks();
  if (res.ok) {
    toast(res.message, 'success');
    recordAction(res.message, async () => {
      await setCharacterPrimaryWorldBook(prevPrimary || target, Boolean(prevPrimary));
      refreshBoundBooks();
      toast('已撤回角色卡主世界书绑定变更', 'info');
    });
  } else {
    toast(res.message, 'warning');
  }
  return res.ok;
}

/**
 * 绑定 / 解绑当前世界书为角色卡附加世界书
 */
export async function toggleCharacterAuxBind(bookName?: string): Promise<boolean> {
  const target = bookName || lorebookState.currentBook;
  if (!target) return false;
  const wasBound = lorebookState.boundBooks.characterAux.includes(target);
  const res = await setCharacterAuxWorldBook(target);
  refreshBoundBooks();
  if (res.ok) {
    toast(res.message, 'success');
    recordAction(res.message, async () => {
      await setCharacterAuxWorldBook(target, wasBound);
      refreshBoundBooks();
      toast('已撤回角色卡附加世界书绑定变更', 'info');
    });
  } else {
    toast(res.message, 'warning');
  }
  return res.ok;
}

/**
 * 绑定 / 解绑当前世界书到当前聊天会话
 */
export async function toggleChatBind(bookName?: string): Promise<boolean> {
  const target = bookName || lorebookState.currentBook;
  if (!target) return false;
  const prevChatBook = lorebookState.boundBooks.chat[0] || '';
  const res = await setChatWorldBook(target);
  refreshBoundBooks();
  if (res.ok) {
    toast(res.message, 'success');
    recordAction(res.message, async () => {
      await setChatWorldBook(prevChatBook || target, Boolean(prevChatBook));
      refreshBoundBooks();
      toast('已撤回聊天会话世界书绑定变更', 'info');
    });
  } else {
    toast(res.message, 'warning');
  }
  return res.ok;
}

/**
 * 绑定 / 解绑当前世界书为全局世界书
 */
export async function toggleGlobalBind(bookName?: string): Promise<boolean> {
  const target = bookName || lorebookState.currentBook;
  if (!target) return false;
  const wasBound = lorebookState.boundBooks.global.includes(target);
  const res = await setGlobalWorldBook(target);
  refreshBoundBooks();
  if (res.ok) {
    toast(res.message, 'success');
    recordAction(res.message, async () => {
      await setGlobalWorldBook(target, wasBound);
      refreshBoundBooks();
      toast('已撤回全局世界书绑定变更', 'info');
    });
  } else {
    toast(res.message, 'warning');
  }
  return res.ok;
}

/**
 * 组级一键总开关：全部开启时点击则全部停用；部分或未开启时点击则全部开启
 */
export async function toggleGroupEnabled(groupName: string): Promise<void> {
  if (!lorebookState.bookData) return;
  const grp = entryGroups.value.find(g => g.name === groupName);
  if (!grp) return;

  const targetDisable = grp.allEnabled;
  for (const entry of grp.entries) {
    entry.disable = targetDisable;
  }
  markDirty();
  await saveImmediately();
}

/**
 * 折叠 / 展开指定分组
 */
export function toggleGroupFold(groupName: string): void {
  lorebookState.expandedGroups[groupName] = !lorebookState.expandedGroups[groupName];
}

/**
 * 获取当前完整分组名称顺序列表（包含所有已知分组）
 */
function getFullGroupOrderList(): string[] {
  const currentVisible = entryGroups.value.map(g => g.name);
  const result = [...currentVisible];
  for (const g of lorebookState.groupOrder) {
    if (!result.includes(g)) {
      result.push(g);
    }
  }
  return result;
}

/**
 * 拖拽调整分组顺序：将 srcGroup 移动到 targetGroup 的 before 或 after 位置
 */
export function reorderGroups(srcGroup: string, targetGroup: string, position: 'before' | 'after'): void {
  if (!lorebookState.currentBook || !lorebookState.bookData || srcGroup === targetGroup) return;
  const list = entryGroups.value.map(g => g.name);
  const srcIdx = list.indexOf(srcGroup);
  const dstIdx = list.indexOf(targetGroup);
  if (srcIdx === -1 || dstIdx === -1) return;

  const prevOrder = [...getFullGroupOrderList()];
  const [moved] = list.splice(srcIdx, 1);
  let insertIdx = list.indexOf(targetGroup);
  if (position === 'after') insertIdx += 1;
  list.splice(insertIdx, 0, moved);

  // 保留因过滤暂时隐藏的分组顺序
  for (const g of lorebookState.groupOrder) {
    if (!list.includes(g)) list.push(g);
  }

  lorebookState.groupOrder = list;
  saveGroupOrderStorage(lorebookState.currentBook, list);
  markDirty();
  void saveImmediately(false);

  recordAction(`调整分组「${srcGroup}」排序位置`, () => {
    lorebookState.groupOrder = prevOrder;
    if (lorebookState.currentBook) {
      saveGroupOrderStorage(lorebookState.currentBook, prevOrder);
    }
    markDirty();
    void saveImmediately(false);
    toast(`已撤回分组「${srcGroup}」的排序调整`, 'info');
  });
}

/**
 * 上移 / 下移指定分组
 */
export function moveGroupOrder(groupName: string, delta: -1 | 1): void {
  if (!lorebookState.currentBook || !lorebookState.bookData) return;
  const list = entryGroups.value.map(g => g.name);
  const idx = list.indexOf(groupName);
  if (idx === -1) return;
  const targetIdx = idx + delta;
  if (targetIdx < 0 || targetIdx >= list.length) return;

  const prevOrder = [...getFullGroupOrderList()];
  const temp = list[idx];
  list[idx] = list[targetIdx];
  list[targetIdx] = temp;

  for (const g of lorebookState.groupOrder) {
    if (!list.includes(g)) list.push(g);
  }

  lorebookState.groupOrder = list;
  saveGroupOrderStorage(lorebookState.currentBook, list);
  markDirty();
  void saveImmediately(false);

  recordAction(`${delta < 0 ? '上移' : '下移'}分组「${groupName}」`, () => {
    lorebookState.groupOrder = prevOrder;
    if (lorebookState.currentBook) {
      saveGroupOrderStorage(lorebookState.currentBook, prevOrder);
    }
    markDirty();
    void saveImmediately(false);
    toast(`已撤回分组「${groupName}」的顺序移动`, 'info');
  });
}

/**
 * 刷新当前世界书快照列表
 */
export function refreshSnapshots(): void {
  if (!lorebookState.currentBook) {
    lorebookState.snapshots = [];
    return;
  }
  lorebookState.snapshots = loadSnapshots(lorebookState.currentBook);
}

/**
 * 记录并保存当前世界书状态为新快照
 */
export function takeSnapshot(name: string): boolean {
  if (!lorebookState.currentBook || !lorebookState.bookData) return false;
  createSnapshot(lorebookState.currentBook, name, lorebookState.bookData);
  refreshSnapshots();
  toast('已保存当前快照', 'success');
  return true;
}

/**
 * 应用并还原快照对应的条目启闭状态
 */
export function applyBookSnapshot(snapshot: WorldBookSnapshot): boolean {
  if (!lorebookState.bookData) return false;
  const changed = applySnapshot(snapshot, lorebookState.bookData);
  if (changed) {
    markDirty();
    void saveImmediately();
    toast(`已还原快照《${snapshot.name}》`, 'success');
  } else {
    toast(`当前状态与快照《${snapshot.name}》完全一致`, 'info');
  }
  return changed;
}

/**
 * 删除快照
 */
export function removeBookSnapshot(id: string): void {
  if (!lorebookState.currentBook) return;
  deleteSnapshot(lorebookState.currentBook, id);
  refreshSnapshots();
  toast('已删除快照', 'info');
}

/**
 * 用当前世界书所有条目的开启/停用状态覆盖指定的快照
 */
export function overwriteBookSnapshot(snapshotId: string): boolean {
  if (!lorebookState.currentBook || !lorebookState.bookData) return false;
  const ok = overwriteSnapshot(snapshotId, lorebookState.currentBook, lorebookState.bookData);
  if (ok) {
    refreshSnapshots();
    toast('已使用当前状态覆盖快照', 'success');
  }
  return ok;
}

/**
 * 获取指定快照与当前条目开启状态的差异
 */
export function getSnapshotDiff(snapshot: WorldBookSnapshot): SnapshotDiff {
  if (!lorebookState.bookData) {
    return { toEnable: [], toDisable: [], identical: true };
  }
  return compareSnapshot(snapshot, lorebookState.bookData);
}

/**
 * 切换多选批量整理模式
 */
export function toggleBatchMode(): void {
  lorebookState.isBatchMode = !lorebookState.isBatchMode;
  if (!lorebookState.isBatchMode) {
    lorebookState.selectedUids = [];
    lorebookState.isRangeMode = false;
    lorebookState.lastSelectedUid = null;
  }
}

/**
 * 切换条目选中状态
 */
export function toggleSelectUid(uid: number): void {
  if (lorebookState.isRangeMode && lorebookState.lastSelectedUid !== null) {
    selectRangeTo(uid);
    return;
  }

  const idx = lorebookState.selectedUids.indexOf(uid);
  if (idx === -1) {
    lorebookState.selectedUids.push(uid);
    lorebookState.lastSelectedUid = uid;
  } else {
    lorebookState.selectedUids.splice(idx, 1);
    lorebookState.lastSelectedUid = uid;
  }
}

/**
 * 连选：从上次选中的条目到目标条目之间的所有条目全部选中
 */
export function selectRangeTo(targetUid: number): void {
  if (lorebookState.lastSelectedUid === null) {
    toggleSelectUid(targetUid);
    return;
  }
  const list = filteredEntries.value.map(e => e.uid);
  const idxA = list.indexOf(lorebookState.lastSelectedUid);
  const idxB = list.indexOf(targetUid);
  if (idxA === -1 || idxB === -1) {
    toggleSelectUid(targetUid);
    return;
  }
  const start = Math.min(idxA, idxB);
  const end = Math.max(idxA, idxB);
  const set = new Set(lorebookState.selectedUids);
  for (let i = start; i <= end; i++) {
    set.add(list[i]);
  }
  lorebookState.selectedUids = Array.from(set);
  lorebookState.lastSelectedUid = targetUid;
  toast(`已连选 ${end - start + 1} 个条目`, 'info');
}

/**
 * 反选当前所有可见条目
 */
export function invertSelection(): void {
  const currentSet = new Set(lorebookState.selectedUids);
  const allUids = filteredEntries.value.map(e => e.uid);
  lorebookState.selectedUids = allUids.filter(uid => !currentSet.has(uid));
  toast(`已反选（当前选中 ${lorebookState.selectedUids.length} 项）`, 'info');
}

/**
 * 全选当前可见条目
 */
export function selectAll(): void {
  lorebookState.selectedUids = filteredEntries.value.map(e => e.uid);
}

/**
 * 取消全选
 */
export function deselectAll(): void {
  lorebookState.selectedUids = [];
  lorebookState.lastSelectedUid = null;
}

/**
 * 批量启用选中条目
 */
export function batchEnable(): void {
  if (!lorebookState.bookData || lorebookState.selectedUids.length === 0) return;
  const count = lorebookState.selectedUids.length;
  const prevStates: Record<number, boolean> = {};
  for (const uid of lorebookState.selectedUids) {
    const entry = lorebookState.bookData.entries[uid];
    if (entry) {
      prevStates[uid] = entry.disable;
      entry.disable = false;
    }
  }
  markDirty();
  void saveImmediately();
  toast(`已启用 ${count} 个条目`, 'success');
  recordAction(`批量启用 ${count} 个条目`, () => {
    if (!lorebookState.bookData) return;
    for (const [uStr, disabled] of Object.entries(prevStates)) {
      const e = lorebookState.bookData.entries[Number(uStr)];
      if (e) e.disable = disabled;
    }
    markDirty();
    void saveImmediately();
    toast(`已撤回批量启用 (${count} 项)`, 'info');
  });
}

/**
 * 批量停用选中条目
 */
export function batchDisable(): void {
  if (!lorebookState.bookData || lorebookState.selectedUids.length === 0) return;
  const count = lorebookState.selectedUids.length;
  const prevStates: Record<number, boolean> = {};
  for (const uid of lorebookState.selectedUids) {
    const entry = lorebookState.bookData.entries[uid];
    if (entry) {
      prevStates[uid] = entry.disable;
      entry.disable = true;
    }
  }
  markDirty();
  void saveImmediately();
  toast(`已停用 ${count} 个条目`, 'info');
  recordAction(`批量停用 ${count} 个条目`, () => {
    if (!lorebookState.bookData) return;
    for (const [uStr, disabled] of Object.entries(prevStates)) {
      const e = lorebookState.bookData.entries[Number(uStr)];
      if (e) e.disable = disabled;
    }
    markDirty();
    void saveImmediately();
    toast(`已撤回批量停用 (${count} 项)`, 'info');
  });
}

/**
 * 批量设置选中条目的激活策略（绿灯/蓝灯/链接）
 */
export function batchSetStrategy(strategy: 'green' | 'blue' | 'purple'): void {
  if (!lorebookState.bookData || lorebookState.selectedUids.length === 0) return;
  const count = lorebookState.selectedUids.length;
  const prevStates: Record<number, { constant: boolean; vectorized?: boolean }> = {};
  for (const uid of lorebookState.selectedUids) {
    const entry = lorebookState.bookData.entries[uid];
    if (entry) {
      prevStates[uid] = {
        constant: entry.constant,
        vectorized: entry.vectorized,
      };
      if (strategy === 'green') {
        entry.constant = false;
        entry.vectorized = false;
      } else if (strategy === 'blue') {
        entry.constant = true;
        entry.vectorized = false;
      } else if (strategy === 'purple') {
        entry.constant = false;
        entry.vectorized = true;
      }
    }
  }
  const label = strategy === 'green' ? '绿灯' : strategy === 'blue' ? '蓝灯' : '链接';
  markDirty();
  void saveImmediately();
  toast(`已将 ${count} 个条目设为${label}`, 'success');
  recordAction(`批量将 ${count} 个条目设为${label}`, () => {
    if (!lorebookState.bookData) return;
    for (const [uStr, prev] of Object.entries(prevStates)) {
      const e = lorebookState.bookData.entries[Number(uStr)];
      if (e) {
        e.constant = prev.constant;
        e.vectorized = prev.vectorized;
      }
    }
    markDirty();
    void saveImmediately();
    toast(`已撤回批量策略变更 (${count} 项)`, 'info');
  });
}

/**
 * 批量按起始值和步长递增/递减调整条目顺序 (Order)
 */
export function batchAdjustOrder(targetUids: number[], startOrder: number, step: number): void {
  if (!lorebookState.bookData || targetUids.length === 0) return;
  const validUids = targetUids.filter(uid => Boolean(lorebookState.bookData?.entries[uid]));
  if (validUids.length === 0) return;

  const safeStart = Number.isFinite(startOrder) ? startOrder : 100;
  const safeStep = Number.isFinite(step) ? step : 1;
  const prevOrders: Record<number, number> = {};

  for (let i = 0; i < validUids.length; i++) {
    const uid = validUids[i];
    const entry = lorebookState.bookData.entries[uid];
    if (entry) {
      prevOrders[uid] = entry.order;
      entry.order = Math.round(safeStart + i * safeStep);
    }
  }

  const count = validUids.length;
  markDirty();
  void saveImmediately();
  toast(`已调整 ${count} 个条目的顺序`, 'success');
  recordAction(
    `批量调整 ${count} 个条目顺序 (起始 ${safeStart}, 步长 ${safeStep >= 0 ? '+' : ''}${safeStep})`,
    () => {
      if (!lorebookState.bookData) return;
      for (const [uStr, order] of Object.entries(prevOrders)) {
        const e = lorebookState.bookData.entries[Number(uStr)];
        if (e) e.order = order;
      }
      markDirty();
      void saveImmediately();
      toast(`已撤回批量顺序调整 (${count} 项)`, 'info');
    },
  );
}

/**
 * 整组一键全选 / 取消全选（用于分组视图多选模式）
 */
export function toggleSelectGroup(groupName: string): void {
  const grp = entryGroups.value.find(g => g.name === groupName);
  if (!grp || grp.entries.length === 0) return;

  const groupUids = grp.entries.map(e => e.uid);
  const selectedSet = new Set(lorebookState.selectedUids);
  const allSelected = groupUids.every(uid => selectedSet.has(uid));

  if (allSelected) {
    for (const uid of groupUids) selectedSet.delete(uid);
  } else {
    for (const uid of groupUids) selectedSet.add(uid);
  }
  lorebookState.selectedUids = Array.from(selectedSet);
}

/**
 * 批量修改插入位置、角色与深度
 */
export function batchAdjustPositionAndDepth(options: {
  targetUids: number[];
  position: number;
  role: number;
  depthMode: 'keep' | 'fixed' | 'increment';
  startDepth: number;
  depthStep: number;
}): void {
  if (!lorebookState.bookData || options.targetUids.length === 0) return;
  const validUids = options.targetUids.filter(uid => Boolean(lorebookState.bookData?.entries[uid]));
  if (validUids.length === 0) return;

  const safeStartDepth = Number.isFinite(options.startDepth) ? options.startDepth : 4;
  const safeStep = Number.isFinite(options.depthStep) ? options.depthStep : 0;
  const targetRole = options.position === 4 ? options.role : 0;

  const prevStates: Record<number, { position: number; role?: number; depth: number }> = {};

  for (let i = 0; i < validUids.length; i++) {
    const uid = validUids[i];
    const entry = lorebookState.bookData.entries[uid];
    if (!entry) continue;

    prevStates[uid] = {
      position: entry.position,
      role: entry.role,
      depth: entry.depth,
    };

    entry.position = options.position;
    entry.role = targetRole;

    if (options.position === 4) {
      if (options.depthMode === 'fixed') {
        entry.depth = Math.max(0, Math.min(100, Math.round(safeStartDepth)));
      } else if (options.depthMode === 'increment') {
        entry.depth = Math.max(0, Math.min(100, Math.round(safeStartDepth + i * safeStep)));
      }
    }
  }

  const count = validUids.length;
  markDirty();
  void saveImmediately();
  toast(`已更新 ${count} 个条目的插入位置/深度`, 'success');
  recordAction(`批量修改 ${count} 个条目插入位置`, () => {
    if (!lorebookState.bookData) return;
    for (const [uStr, prev] of Object.entries(prevStates)) {
      const e = lorebookState.bookData.entries[Number(uStr)];
      if (e) {
        e.position = prev.position;
        e.role = prev.role;
        e.depth = prev.depth;
      }
    }
    markDirty();
    void saveImmediately();
    toast(`已撤回批量位置/深度修改 (${count} 项)`, 'info');
  });
}

/**
 * 跨世界书批量复制或移动选中条目
 */
export async function batchTransferEntries(options: {
  targetBook: string;
  mode: 'copy' | 'move';
  targetGroupMode: 'keep' | 'custom';
  customGroup: string;
}): Promise<boolean> {
  const sourceBook = lorebookState.currentBook;
  if (!sourceBook || !lorebookState.bookData || lorebookState.selectedUids.length === 0) return false;
  if (!options.targetBook || options.targetBook === sourceBook) {
    toast('请选择与当前不同的目标世界书', 'warning');
    return false;
  }

  const targetData = await fetchWorldBookData(options.targetBook, false);
  if (!targetData) {
    toast(`读取目标世界书《${options.targetBook}》失败`, 'warning');
    return false;
  }
  if (!targetData.entries || typeof targetData.entries !== 'object') {
    targetData.entries = {};
  }

  // 按当前筛选视图顺序排列要传输的条目，保持视觉顺序一致
  const selectedSet = new Set(lorebookState.selectedUids);
  const orderedSelectedUids = filteredEntries.value
    .map(e => e.uid)
    .filter(uid => selectedSet.has(uid));
  for (const uid of lorebookState.selectedUids) {
    if (!orderedSelectedUids.includes(uid) && lorebookState.bookData.entries[uid]) {
      orderedSelectedUids.push(uid);
    }
  }
  if (orderedSelectedUids.length === 0) return false;

  const existingTargetUids = new Set(
    Object.keys(targetData.entries)
      .map(Number)
      .filter(n => !Number.isNaN(n)),
  );
  let nextUid = 0;

  const addedTargetUids: number[] = [];
  const movedBackups: Record<number, WorldInfoEntry> = {};

  for (const srcUid of orderedSelectedUids) {
    const srcEntry = lorebookState.bookData.entries[srcUid];
    if (!srcEntry) continue;

    while (existingTargetUids.has(nextUid)) {
      nextUid++;
    }
    const newUid = nextUid;
    existingTargetUids.add(newUid);

    const cloned: WorldInfoEntry = {
      ...JSON.parse(JSON.stringify(srcEntry)),
      uid: newUid,
      displayIndex: newUid,
    };

    if (options.targetGroupMode === 'custom') {
      const cleanGrp = options.customGroup.trim();
      cloned.display_group = cleanGrp;
      if (!cloned.extensions) cloned.extensions = {};
      (cloned.extensions as any).display_group = cleanGrp;
    }

    targetData.entries[newUid] = cloned;
    addedTargetUids.push(newUid);

    if (options.mode === 'move') {
      movedBackups[srcUid] = JSON.parse(JSON.stringify(srcEntry));
      delete lorebookState.bookData.entries[srcUid];
    }
  }

  if (addedTargetUids.length === 0) return false;

  saveGroupStorage(options.targetBook, targetData);
  const targetSaved = await saveWorldBookData(options.targetBook, targetData);
  if (!targetSaved) {
    // 写入失败时回滚源书删除操作
    if (options.mode === 'move') {
      for (const [uStr, backup] of Object.entries(movedBackups)) {
        lorebookState.bookData.entries[Number(uStr)] = backup;
      }
    }
    toast(`保存到目标世界书《${options.targetBook}》失败`, 'warning');
    return false;
  }

  if (options.mode === 'move') {
    if (lorebookState.activeUid !== null && movedBackups[lorebookState.activeUid]) {
      lorebookState.activeUid = null;
    }
    lorebookState.selectedUids = [];
    saveGroupStorage(sourceBook, lorebookState.bookData);
    markDirty();
    await saveImmediately();
  }

  const count = addedTargetUids.length;
  const verb = options.mode === 'move' ? '移动' : '复制';
  toast(`已将 ${count} 个条目${verb}至《${options.targetBook}》`, 'success');

  recordAction(`将 ${count} 个条目从《${sourceBook}》${verb}至《${options.targetBook}》`, async () => {
    const latestTarget = await fetchWorldBookData(options.targetBook, false);
    if (latestTarget?.entries) {
      for (const addedUid of addedTargetUids) {
        delete latestTarget.entries[addedUid];
      }
      saveGroupStorage(options.targetBook, latestTarget);
      await saveWorldBookData(options.targetBook, latestTarget);
    }

    if (options.mode === 'move') {
      if (lorebookState.currentBook === sourceBook && lorebookState.bookData) {
        for (const [uStr, backup] of Object.entries(movedBackups)) {
          lorebookState.bookData.entries[Number(uStr)] = backup;
        }
        saveGroupStorage(sourceBook, lorebookState.bookData);
        markDirty();
        await saveImmediately();
      } else {
        const latestSource = await fetchWorldBookData(sourceBook, false);
        if (latestSource?.entries) {
          for (const [uStr, backup] of Object.entries(movedBackups)) {
            latestSource.entries[Number(uStr)] = backup;
          }
          saveGroupStorage(sourceBook, latestSource);
          await saveWorldBookData(sourceBook, latestSource);
        }
      }
    }
    toast(`已撤回跨书${verb} (${count} 项)`, 'info');
  });

  return true;
}

/**
 * 全局查找与批量替换（支持当前书全部或已选条目，涵盖标题、触发词与正文）
 */
export function batchGlobalSearchReplace(options: {
  scope: 'all' | 'selected';
  searchText: string;
  replaceText: string;
  caseSensitive: boolean;
  inComment: boolean;
  inKeys: boolean;
  inContent: boolean;
}): { matchedEntries: number; totalReplacements: number } {
  if (!lorebookState.bookData || !options.searchText) {
    return { matchedEntries: 0, totalReplacements: 0 };
  }

  const targetEntries: WorldInfoEntry[] =
    options.scope === 'selected'
      ? lorebookState.selectedUids
          .map(uid => lorebookState.bookData!.entries[uid])
          .filter((e): e is WorldInfoEntry => Boolean(e))
      : Object.values(lorebookState.bookData.entries);

  if (targetEntries.length === 0) {
    return { matchedEntries: 0, totalReplacements: 0 };
  }

  const escaped = options.searchText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const flags = options.caseSensitive ? 'g' : 'gi';
  const regex = new RegExp(escaped, flags);

  let matchedEntries = 0;
  let totalReplacements = 0;
  const prevBackups: Record<
    number,
    { comment: string; key: string[]; keysecondary: string[]; content: string }
  > = {};

  for (const entry of targetEntries) {
    let entryHits = 0;
    const backup = {
      comment: entry.comment || '',
      key: Array.isArray(entry.key) ? [...entry.key] : [],
      keysecondary: Array.isArray(entry.keysecondary) ? [...entry.keysecondary] : [],
      content: entry.content || '',
    };

    if (options.inComment && entry.comment) {
      const m = entry.comment.match(regex);
      if (m?.length) {
        entryHits += m.length;
        entry.comment = entry.comment.replace(regex, () => options.replaceText);
      }
    }

    if (options.inKeys) {
      if (Array.isArray(entry.key)) {
        entry.key = entry.key.map(k => {
          const m = k.match(regex);
          if (m?.length) {
            entryHits += m.length;
            return k.replace(regex, () => options.replaceText);
          }
          return k;
        });
      }
      if (Array.isArray(entry.keysecondary)) {
        entry.keysecondary = entry.keysecondary.map(k => {
          const m = k.match(regex);
          if (m?.length) {
            entryHits += m.length;
            return k.replace(regex, () => options.replaceText);
          }
          return k;
        });
      }
    }

    if (options.inContent && entry.content) {
      const m = entry.content.match(regex);
      if (m?.length) {
        entryHits += m.length;
        entry.content = entry.content.replace(regex, () => options.replaceText);
      }
    }

    if (entryHits > 0) {
      prevBackups[entry.uid] = backup;
      matchedEntries++;
      totalReplacements += entryHits;
    }
  }

  if (totalReplacements > 0) {
    markDirty();
    void saveImmediately();
    toast(`已在 ${matchedEntries} 个条目中替换 ${totalReplacements} 处`, 'success');
    recordAction(`全局替换「${options.searchText}」->「${options.replaceText}」(${totalReplacements}处)`, () => {
      if (!lorebookState.bookData) return;
      for (const [uStr, prev] of Object.entries(prevBackups)) {
        const e = lorebookState.bookData.entries[Number(uStr)];
        if (e) {
          e.comment = prev.comment;
          e.key = prev.key;
          e.keysecondary = prev.keysecondary;
          e.content = prev.content;
        }
      }
      markDirty();
      void saveImmediately();
      toast(`已撤回全局替换 (${totalReplacements} 处)`, 'info');
    });
  } else {
    toast('未找到匹配的文本内容', 'info');
  }

  return { matchedEntries, totalReplacements };
}

/**
 * 批量删除选中条目
 */
export function batchDelete(): void {
  if (!lorebookState.bookData || lorebookState.selectedUids.length === 0) return;
  const count = lorebookState.selectedUids.length;
  const deletedEntries: Record<number, WorldInfoEntry> = {};
  for (const uid of lorebookState.selectedUids) {
    if (lorebookState.bookData.entries[uid]) {
      deletedEntries[uid] = JSON.parse(JSON.stringify(lorebookState.bookData.entries[uid]));
      delete lorebookState.bookData.entries[uid];
    }
  }
  lorebookState.selectedUids = [];
  lorebookState.isBatchMode = false;
  markDirty();
  void saveImmediately();
  toast(`已删除 ${count} 个条目`, 'info');
  recordAction(`批量删除 ${count} 个条目`, () => {
    if (!lorebookState.bookData) return;
    for (const [uStr, entry] of Object.entries(deletedEntries)) {
      lorebookState.bookData.entries[Number(uStr)] = entry;
    }
    markDirty();
    void saveImmediately();
    toast(`已恢复批量删除的 ${count} 个条目`, 'success');
  });
}

/**
 * 批量设置分组
 */
export async function batchSetGroup(groupName: string): Promise<void> {
  if (!lorebookState.bookData || lorebookState.selectedUids.length === 0) return;
  const cleanGrp = groupName.trim();
  const count = lorebookState.selectedUids.length;
  const prevGroups: Record<number, string> = {};

  for (const uid of lorebookState.selectedUids) {
    const entry = lorebookState.bookData.entries[uid];
    if (entry) {
      prevGroups[uid] = entry.display_group || '';
      entry.display_group = cleanGrp;
      if (!entry.extensions) entry.extensions = {};
      (entry.extensions as any).display_group = cleanGrp;
    }
  }
  saveGroupStorage(lorebookState.currentBook, lorebookState.bookData);
  markDirty();
  await saveImmediately();
  toast(`已将选中条目移入分组「${cleanGrp || '未分组'}」`, 'success');

  recordAction(`移动 ${count} 个条目至分组「${cleanGrp || '未分组'}」`, () => {
    if (!lorebookState.bookData) return;
    for (const [uStr, grp] of Object.entries(prevGroups)) {
      const e = lorebookState.bookData.entries[Number(uStr)];
      if (e) {
        e.display_group = grp;
        if (!e.extensions) e.extensions = {};
        (e.extensions as any).display_group = grp;
      }
    }
    saveGroupStorage(lorebookState.currentBook, lorebookState.bookData);
    markDirty();
    void saveImmediately();
    toast(`已撤回分组移动 (${count} 项)`, 'info');
  });
}

/**
 * 批量删除多本世界书
 */
export async function batchDeleteBooks(
  names: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<boolean> {
  if (!names.length) return false;
  const res = await batchDeleteWorldBooks(names, onProgress);
  if (res.success > 0) {
    toast(
      res.failed === 0
        ? `已删除 ${res.success} 本世界书`
        : `已删除 ${res.success} 本，${res.failed} 本失败`,
      res.failed === 0 ? 'success' : 'warning',
    );
    const deletedSet = new Set(res.deletedNames.length ? res.deletedNames : names);
    lorebookState.books = lorebookState.books.filter(b => !deletedSet.has(b));
    for (const key of Object.keys(lorebookState.scopeBooks) as BookScopeFilter[]) {
      if (deletedSet.has(lorebookState.scopeBooks[key])) {
        lorebookState.scopeBooks[key] = '';
      }
    }
    saveScopeBooks(lorebookState.scopeBooks);
    const sortMap = loadBookSortOrders();
    for (const n of deletedSet) {
      delete sortMap[n];
      try {
        localStorage.removeItem(getGroupStorageKey(n));
        localStorage.removeItem(getGroupOrderStorageKey(n));
      } catch {}
    }
    saveBookSortOrders(sortMap);
    if (deletedSet.has(lorebookState.currentBook)) {
      lorebookState.currentBook = '';
      lorebookState.bookData = null;
      lorebookState.activeUid = null;
      lorebookState.groupOrder = [];
      const available = getBooksForScope(lorebookState.bookScope);
      if (available.length > 0) {
        await selectWorldBook(available[0], false, false);
      }
    }
    refreshBoundBooks();
    return true;
  } else {
    toast('删除失败', 'warning');
    return false;
  }
}

/**
 * 批量导入多本世界书 JSON（滑动窗口 8 并发读取与写入，避免单本大文件阻塞队列）
 */
export async function batchImportBooks(
  files: FileList | File[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ success: number; failed: number; names: string[] }> {
  let success = 0;
  let failed = 0;
  let completed = 0;
  const importedNames: string[] = [];
  const fileArray = Array.from(files);
  const total = fileArray.length;

  await runWithConcurrency(fileArray, 8, async file => {
    const bookName = file.name.replace(/\.json$/i, '').trim();
    let ok = false;
    if (bookName) {
      try {
        const text = await file.text();
        ok = await importWorldBookFromJson(bookName, text, { skipHostNotify: true, skipSort: true });
      } catch (err) {
        console.error(`[Lorebook] Failed to import ${file.name}:`, err);
      }
    }
    completed++;
    if (ok && bookName) {
      success++;
      importedNames.push(bookName);
    } else {
      failed++;
    }
    onProgress?.(completed, total);
  });

  if (success > 0) {
    const hostWI = await getHostWorldInfo();
    if (Array.isArray(hostWI?.world_names)) {
      hostWI.world_names.sort((a: string, b: string) => a.localeCompare(b));
    }

    const mergedSet = new Set([...lorebookState.books, ...importedNames]);
    lorebookState.books = Array.from(mergedSet).sort((a, b) => a.localeCompare(b));
    refreshBoundBooks();

    // 若当前未选世界书，或刚刚导入的书包含当前书，立即从内存缓存秒开
    if (!lorebookState.currentBook && importedNames[0]) {
      await selectWorldBook(importedNames[0], false, false);
    } else if (lorebookState.currentBook && importedNames.includes(lorebookState.currentBook)) {
      await selectWorldBook(lorebookState.currentBook, true, false);
    }

    // 后台统一同步一次酒馆原生世界书列表与事件，不阻塞界面
    void syncHostWorldInfoList();

    if (failed === 0) {
      toast(`已导入 ${success} 本世界书`, 'success');
    } else {
      toast(`已导入 ${success} 本，${failed} 本失败`, 'warning');
    }
  } else {
    toast('导入失败，请检查文件格式', 'warning');
  }

  return { success, failed, names: importedNames };
}

function sanitizeDownloadFilename(name: string, fallback = 'lorebook'): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = host.URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => host.URL.revokeObjectURL(url), 1000);
}

function formatExportTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

async function resolveWorldBookRawJsonForExport(bookName: string): Promise<string | null> {
  if (!bookName) return null;
  if (bookName === lorebookState.currentBook && lorebookState.bookData) {
    if (editorFlushCallback) {
      try {
        editorFlushCallback();
      } catch {
        /* ignore */
      }
    }
    return JSON.stringify(lorebookState.bookData, null, 2);
  }
  return fetchWorldBookRawJson(bookName);
}

/**
 * 导出单本完整世界书为标准 JSON 文件（可直接导入酒馆或其他设备）
 */
export async function exportWorldBook(bookName?: string): Promise<boolean> {
  const targetName = (bookName || lorebookState.currentBook || '').trim();
  if (!targetName) {
    toast('请先选择世界书', 'warning');
    return false;
  }

  const jsonStr = await resolveWorldBookRawJsonForExport(targetName);
  if (!jsonStr) {
    toast(`导出失败：无法读取「${targetName}」`, 'warning');
    return false;
  }

  const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(blob, `${sanitizeDownloadFilename(targetName)}.json`);
  toast(`已导出「${targetName}」`, 'success');
  return true;
}

/**
 * 批量导出多本完整世界书（滑动窗口 8 并发 + 零重复反序列化，支持打包 ZIP 或逐个下载 JSON）
 */
export async function batchExportBooks(
  names: string[],
  mode: 'zip' | 'json' = 'zip',
  onProgress?: (done: number, total: number) => void,
): Promise<{ success: number; failed: number }> {
  const uniqueNames = Array.from(new Set(names.map(n => n.trim()).filter(Boolean)));
  if (uniqueNames.length === 0) {
    toast('请先选择世界书', 'warning');
    return { success: 0, failed: 0 };
  }

  let completed = 0;
  const total = uniqueNames.length;
  const results = await runWithConcurrency(uniqueNames, 8, async name => {
    let content: string | null = null;
    try {
      content = await resolveWorldBookRawJsonForExport(name);
    } catch (err) {
      console.error(`[Lorebook] Failed to export worldbook "${name}":`, err);
    }
    completed++;
    onProgress?.(completed, total);
    return { name, content };
  });

  const exported: Array<{ bookName: string; filename: string; content: string }> = [];
  let failed = 0;
  for (const r of results) {
    if (r.content !== null) {
      exported.push({
        bookName: r.name,
        filename: `${sanitizeDownloadFilename(r.name)}.json`,
        content: r.content,
      });
    } else {
      failed++;
    }
  }

  const success = exported.length;
  if (success === 0) {
    toast('批量导出失败', 'warning');
    return { success: 0, failed };
  }

  if (mode === 'zip' && success > 1) {
    const zipBlob = createZipBlob(
      exported.map(item => ({
        name: item.filename,
        content: item.content,
      })),
    );
    triggerBlobDownload(zipBlob, `lorebooks_${formatExportTimestamp()}.zip`);
    if (failed === 0) {
      toast(`已导出 ${success} 本世界书 (ZIP)`, 'success');
    } else {
      toast(`已导出 ${success} 本，${failed} 本失败`, 'warning');
    }
  } else {
    for (let i = 0; i < exported.length; i++) {
      const item = exported[i];
      const blob = new Blob([item.content], { type: 'application/json;charset=utf-8' });
      triggerBlobDownload(blob, item.filename);
      if (i < exported.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 180));
      }
    }
    if (failed === 0) {
      toast(
        success === 1 ? `已导出「${exported[0].bookName}」` : `已导出 ${success} 本世界书`,
        'success',
      );
    } else {
      toast(`已导出 ${success} 本，${failed} 本失败`, 'warning');
    }
  }

  return { success, failed };
}

/**
 * 批量导出选中的条目（或整本书）为 JSON 文件
 */
export function batchExportJson(): void {
  if (!lorebookState.bookData) return;
  const exportEntries: Record<string | number, WorldInfoEntry> = {};
  const uids = lorebookState.selectedUids.length > 0
    ? lorebookState.selectedUids
    : Object.keys(lorebookState.bookData.entries).map(Number);

  for (const uid of uids) {
    const entry = lorebookState.bookData.entries[uid];
    if (entry) {
      exportEntries[uid] = JSON.parse(JSON.stringify(entry));
    }
  }

  const payload = {
    entries: exportEntries,
  };
  const jsonStr = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${lorebookState.currentBook || 'lorebook'}_entries.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast(`已导出 ${uids.length} 个条目`, 'success');
}

/**
 * 批量导入 JSON 条目
 */
export function batchImportJson(jsonStr: string): boolean {
  if (!lorebookState.bookData) return false;
  try {
    const data = JSON.parse(jsonStr);
    let count = 0;
    const entriesToImport: WorldInfoEntry[] = [];

    if (data.entries && typeof data.entries === 'object') {
      entriesToImport.push(...Object.values(data.entries) as WorldInfoEntry[]);
    } else if (Array.isArray(data)) {
      entriesToImport.push(...data as WorldInfoEntry[]);
    }

    const existingUids = new Set(
      Object.keys(lorebookState.bookData.entries)
        .map(k => Number(k))
        .filter(n => !Number.isNaN(n)),
    );
    let nextUid = 0;

    for (const raw of entriesToImport) {
      if (raw && typeof raw === 'object') {
        while (existingUids.has(nextUid)) {
          nextUid++;
        }
        const newUid = nextUid;
        existingUids.add(newUid);
        const template = createEntryTemplate(newUid);
        const entry: WorldInfoEntry = {
          ...template,
          ...raw,
          uid: newUid,
        };
        lorebookState.bookData.entries[newUid] = entry;
        count++;
      }
    }

    if (count > 0) {
      markDirty();
      void saveImmediately();
      toast(`已成功导入 ${count} 个条目`, 'success');
      return true;
    }
    toast('未在文件中发现有效条目', 'warning');
    return false;
  } catch (err) {
    console.error('[Lorebook] Import JSON failed:', err);
    toast('解析 JSON 失败，文件格式可能有误', 'warning');
    return false;
  }
}

/**
 * 检查并更新上一轮触发数据
 */
export async function checkLastActivation(): Promise<void> {
  const batch = await fetchLastActivation();
  lorebookState.lastActivationBatch = batch;
}
