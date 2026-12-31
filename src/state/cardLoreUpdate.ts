import { reactive } from 'vue';
import { getContext } from '@/st/context';
import {
  fetchWorldBookData,
  getHostWorldInfo,
  normalizeWorldBookData,
  saveWorldBookData,
  setCharacterPrimaryWorldBook,
  type WorldInfoData,
} from '@/api/lorebook';
import {
  buildMergedWorldBook,
  computeWorldBookDiff,
  summarizeChoices,
  type EntryChoice,
  type WorldBookDiffResult,
} from '@/api/worldbookDiff';
import { createBookBackup } from '@/api/bookBackups';
import { toast } from '@/st/toast';
import { ui, openApp } from '@/state/ui';
import {
  lorebookState,
  selectWorldBook,
  refreshBoundBooks,
  saveImmediately,
} from '@/state/lorebook';

export type CardLoreSource = 'native' | 'tavern-helper' | 'tauri-conflict' | 'manual';

export type CardLoreFilter = 'changed' | 'all' | 'modified' | 'added' | 'removed' | 'unchanged';

export interface CardLoreUpdateState {
  visible: boolean;
  loading: boolean;
  applying: boolean;
  error: string;
  source: CardLoreSource | '';
  chid: number | null;
  characterName: string;
  bookName: string;
  existing: WorldInfoData | null;
  incoming: WorldInfoData | null;
  diff: WorldBookDiffResult | null;
  filter: CardLoreFilter;
  expanded: Record<string, boolean>;
  /** 正在加载/等待中的书名，用于去重（原生弹窗与酒馆助手可能同时触发） */
  pendingKey: string;
}

export const cardLoreUpdateState = reactive<CardLoreUpdateState>({
  visible: false,
  loading: false,
  applying: false,
  error: '',
  source: '',
  chid: null,
  characterName: '',
  bookName: '',
  existing: null,
  incoming: null,
  diff: null,
  filter: 'changed',
  expanded: {},
  pendingKey: '',
});

export interface ExternalCardLoreHooks {
  /** 由外部接管落盘（例如 TauriTavern 的冲突解析接口），返回合并后的世界书数据 */
  onApply: (merged: WorldInfoData) => Promise<boolean> | boolean;
  /** 用户取消/关闭弹窗（外部据此走“保留当前”分支） */
  onCancel: () => void;
}

export interface OpenCardLoreOptions {
  source: CardLoreSource;
  chid: number | string | null;
  characterName?: string;
  bookName: string;
  incoming: WorldInfoData;
  existingData?: WorldInfoData | null;
  external?: ExternalCardLoreHooks;
}

let externalHooks: ExternalCardLoreHooks | null = null;

/**
 * 将角色卡内嵌世界书（character_book）转换为酒馆标准世界书数据
 */
export async function convertCardBookToIncoming(book: any): Promise<WorldInfoData | null> {
  if (!book || typeof book !== 'object') return null;
  try {
    const hostWI = await getHostWorldInfo();
    const cloned = JSON.parse(JSON.stringify(book));
    if (hostWI && typeof hostWI.convertCharacterBook === 'function' && Array.isArray(cloned.entries)) {
      const converted = hostWI.convertCharacterBook(cloned);
      if (converted && converted.entries && typeof converted.entries === 'object') {
        return converted as WorldInfoData;
      }
    }
    return normalizeWorldBookData(cloned, hostWI);
  } catch (err) {
    console.warn('[FluentLorebook] 转换角色卡内嵌世界书失败:', err);
    return null;
  }
}

export async function openCardLoreUpdate(opts: OpenCardLoreOptions): Promise<boolean> {
  const key = opts.bookName;
  if (!key || !opts.incoming) return false;

  // 同一本书已在弹窗中 / 正在加载 → 去重
  if (cardLoreUpdateState.visible && cardLoreUpdateState.bookName === key) return false;
  if (cardLoreUpdateState.pendingKey === key) return false;

  externalHooks = opts.external ?? null;
  cardLoreUpdateState.pendingKey = key;
  cardLoreUpdateState.visible = true;
  cardLoreUpdateState.loading = true;
  cardLoreUpdateState.applying = false;
  cardLoreUpdateState.error = '';
  cardLoreUpdateState.source = opts.source;
  cardLoreUpdateState.chid = opts.chid !== null && opts.chid !== undefined && opts.chid !== '' ? Number(opts.chid) : null;
  cardLoreUpdateState.characterName = opts.characterName || '';
  cardLoreUpdateState.bookName = key;
  cardLoreUpdateState.incoming = opts.incoming;
  cardLoreUpdateState.existing = null;
  cardLoreUpdateState.diff = null;
  cardLoreUpdateState.filter = 'changed';
  cardLoreUpdateState.expanded = {};

  try {
    let existing = opts.existingData ?? null;
    if (!existing) {
      // 强制从服务端读取旧数据，避免内存缓存被原生 saveWorldInfo 提前写脏
      existing = await fetchWorldBookData(key, true);
    }
    if (!existing) throw new Error('读取当前世界书失败，可能已被删除');

    if (!cardLoreUpdateState.visible || cardLoreUpdateState.bookName !== key) return false;

    const diff = computeWorldBookDiff(existing, opts.incoming);
    cardLoreUpdateState.existing = existing;
    cardLoreUpdateState.diff = diff;

    // 变更条目较少时默认展开，方便一眼看到差异
    const changed = diff.entries.filter(e => e.status !== 'unchanged');
    if (changed.length <= 3) {
      for (const e of changed) cardLoreUpdateState.expanded[e.key] = true;
    }
    cardLoreUpdateState.loading = false;
    return true;
  } catch (err: any) {
    console.error('[FluentLorebook] 打开世界书对比失败:', err);
    cardLoreUpdateState.loading = false;
    cardLoreUpdateState.error = err?.message || '读取世界书失败';
    return false;
  } finally {
    if (cardLoreUpdateState.pendingKey === key) cardLoreUpdateState.pendingKey = '';
  }
}

export function closeCardLoreUpdate(): void {
  if (cardLoreUpdateState.applying) return;
  externalHooks = null;
  cardLoreUpdateState.visible = false;
  cardLoreUpdateState.loading = false;
  cardLoreUpdateState.error = '';
  cardLoreUpdateState.diff = null;
  cardLoreUpdateState.existing = null;
  cardLoreUpdateState.incoming = null;
  cardLoreUpdateState.bookName = '';
  cardLoreUpdateState.expanded = {};
}

/**
 * 用户主动取消/关闭弹窗：若由外部流程（TauriTavern 冲突弹窗）打开，会通知其走“保留当前”分支
 */
export function cancelCardLoreUpdate(): void {
  if (cardLoreUpdateState.applying) return;
  const hooks = externalHooks;
  externalHooks = null;
  try {
    hooks?.onCancel();
  } catch (err) {
    console.warn('[FluentLorebook] 外部取消回调异常:', err);
  }
  closeCardLoreUpdate();
}

export function setCardLoreFilter(filter: CardLoreFilter): void {
  cardLoreUpdateState.filter = filter;
}

export function toggleCardLoreEntry(key: string): void {
  cardLoreUpdateState.expanded[key] = !cardLoreUpdateState.expanded[key];
}

export function setCardLoreExpandedAll(expand: boolean): void {
  const entries = cardLoreUpdateState.diff?.entries ?? [];
  const next: Record<string, boolean> = {};
  if (expand) {
    for (const e of entries) {
      if (e.status !== 'unchanged') next[e.key] = true;
    }
  }
  cardLoreUpdateState.expanded = next;
}

export function setEntryChoice(key: string, choice: EntryChoice): void {
  const entry = cardLoreUpdateState.diff?.entries.find(e => e.key === key);
  if (entry && entry.status !== 'unchanged') entry.choice = choice;
}

export function setAllEntryChoices(choice: EntryChoice): void {
  const entries = cardLoreUpdateState.diff?.entries ?? [];
  for (const e of entries) {
    if (e.status !== 'unchanged') e.choice = choice;
  }
}

export function openAppAtBook(bookName: string): void {
  void selectWorldBook(bookName).catch(err => toast(`加载世界书失败：${err?.message || err}`, 'error'));
  openApp('lorebook');
}

/**
 * 应用当前选择（默认全部采用新版 = 原生覆盖；可逐条保留旧版）
 */
export async function applyCardLoreUpdate(): Promise<boolean> {
  const { diff, existing, incoming, bookName, applying, source } = cardLoreUpdateState;
  if (applying || !diff || !incoming || !bookName) return false;
  if (diff.identical) {
    closeCardLoreUpdate();
    return false;
  }

  cardLoreUpdateState.applying = true;
  try {
    const merged = buildMergedWorldBook(existing, incoming, diff.entries);
    const summary = summarizeChoices(diff.entries);

    // 1. 更新前整本备份旧版
    if (ui.cardLoreAutoBackup && existing) {
      createBookBackup(bookName, existing, {
        reason: 'card-update',
        source,
        summary: { ...diff.stats },
      });
    }

    const hooks = externalHooks;
    if (hooks) {
      // 外部流程接管：由调用方（如 TauriTavern 冲突解析）完成服务端写入与角色卡绑定
      externalHooks = null;
      const okExt = await hooks.onApply(merged);
      if (!okExt) throw new Error('应用更改失败');
      try {
        refreshBoundBooks();
      } catch (err) {
        console.warn('[FluentLorebook] 刷新绑定状态失败:', err);
      }
    } else {
      // 2. 写入世界书（直接走插件落盘通道：写缓存 + 通知事件，跳过原生编辑器重绘）
      const ok = await saveWorldBookData(bookName, merged, { skipSort: true });
      if (!ok) throw new Error('保存世界书失败');

      // 3. 绑定为当前角色卡主世界书（持久化到角色卡扩展字段）
      try {
        await setCharacterPrimaryWorldBook(bookName, true);
      } catch (err) {
        console.warn('[FluentLorebook] 绑定角色卡主世界书失败:', err);
      }

      // 4. 刷新插件内状态
      try {
        refreshBoundBooks();
        if (ui.open && lorebookState.currentBook === bookName) {
          await selectWorldBook(bookName, true, true);
        }
      } catch (err) {
        console.warn('[FluentLorebook] 刷新插件状态失败:', err);
      }
    }

    const parts: string[] = [];
    if (summary.willAdd) parts.push(`新增 ${summary.willAdd}`);
    if (summary.willUpdate) parts.push(`更新 ${summary.willUpdate}`);
    if (summary.willKeepOld) parts.push(`保留旧版 ${summary.willKeepOld}`);
    if (summary.willRemove) parts.push(`删除 ${summary.willRemove}`);
    if (summary.willKeepRemoved) parts.push(`保留旧条目 ${summary.willKeepRemoved}`);

    toast(`《${bookName}》${parts.length ? parts.join(' · ') : '已更新'}`, 'success', {
      title: '世界书已更新',
      duration: 5200,
      action: {
        label: '查看',
        onClick: () => openAppAtBook(bookName),
      },
    });

    cardLoreUpdateState.applying = false;
    closeCardLoreUpdate();
    return true;
  } catch (err: any) {
    console.error('[FluentLorebook] 应用世界书更新失败:', err);
    cardLoreUpdateState.applying = false;
    toast(`更新失败：${err?.message || err}`, 'error');
    return false;
  }
}

/**
 * 手动入口：将当前世界书与当前角色卡内嵌世界书对比
 */
export async function openCardLoreUpdateManual(): Promise<void> {
  const bookName = lorebookState.currentBook;
  if (!bookName) {
    toast('请先选择一本世界书', 'warning');
    return;
  }
  const ctx = getContext();
  const chid = ctx?.characterId;
  const char = chid !== undefined && chid !== null ? (ctx?.characters as any[])?.[chid as any] : null;
  const book = char?.data?.character_book;
  if (!char || !book) {
    toast('当前角色卡没有内嵌世界书', 'warning');
    return;
  }
  const incoming = await convertCardBookToIncoming(book);
  if (!incoming) {
    toast('解析角色卡内嵌世界书失败', 'warning');
    return;
  }
  if (lorebookState.isDirty && lorebookState.currentBook === bookName) {
    await saveImmediately(false);
  }
  await openCardLoreUpdate({
    source: 'manual',
    chid: chid ?? null,
    characterName: char.name || '',
    bookName,
    incoming,
  });
}
