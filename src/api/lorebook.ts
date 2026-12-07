import { getContext } from '@/st/context';
import { host, doc, hostFetch, hostDynamicImport } from '@/st/host';

/**
 * 滑动窗口并发池：避免 chunked Promise.all 中单个大文件阻塞整批队列
 */
export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  const runners = Array.from({ length: workerCount }, async () => {
    while (true) {
      const current = nextIndex++;
      if (current >= items.length) break;
      results[current] = await worker(items[current], current);
    }
  });

  await Promise.all(runners);
  return results;
}

export interface WorldInfoEntry {
  uid: number;
  key: string[];
  keysecondary: string[];
  comment: string;
  content: string;
  constant: boolean;
  selective: boolean;
  selectiveLogic: number; // 0: AND ANY, 1: AND ALL, 2: NOT ANY, 3: NOT ALL
  addMemo?: boolean;
  order: number;
  position: number;
  disable: boolean;
  excludeRecursion: boolean;
  preventRecursion: boolean;
  delayUntilRecursion?: boolean | number;
  probability: number;
  useProbability: boolean;
  depth: number;
  display_group?: string;
  group: string;
  groupOverride: boolean;
  groupWeight: number;
  scanDepth: number | null;
  caseSensitive: boolean | null;
  matchWholeWords: boolean | null;
  useGroupScoring: boolean | null;
  automationId?: string;
  role?: number;
  vectorized?: boolean;
  sticky?: number | null;
  cooldown?: number | null;
  delay?: number | null;
  displayIndex?: number;
  [k: string]: unknown;
}

export interface WorldInfoData {
  entries: Record<string | number, WorldInfoEntry>;
  originalData?: Record<string, unknown>;
  [k: string]: unknown;
}

export interface WorldBookMeta {
  name: string;
  entryCount?: number;
}

function getHeaders(): Record<string, string> {
  const ctx = getContext();
  const baseHeaders = ctx?.getRequestHeaders?.() ?? {};
  return {
    'Content-Type': 'application/json',
    ...baseHeaders,
  };
}

/**
 * 宿主 SillyTavern world-info 原生模块的动态桥接
 * 通过动态 import 加载酒馆原生 /scripts/world-info.js 模块，
 * 直接操作酒馆内建的全局 worldInfoCache、selected_world_info、world_names 及编辑抽屉
 */
let hostWIModulePromise: Promise<any> | null = null;
let cachedHostWI: any = null;

export async function getHostWorldInfo(): Promise<any> {
  if (cachedHostWI) return cachedHostWI;
  if (hostWIModulePromise) return hostWIModulePromise;
  hostWIModulePromise = (async () => {
    try {
      const mod = await hostDynamicImport('/scripts/world-info.js');
      cachedHostWI = mod;
      return mod;
    } catch (err) {
      console.warn('[Lorebook] Could not dynamically load /scripts/world-info.js', err);
      return null;
    }
  })();
  return hostWIModulePromise;
}

// 预热加载宿主 world-info 模块，确保同步函数（如 getBoundWorldBooks）可即时访问 cachedHostWI
void getHostWorldInfo();

/**
 * 读取世界书缓存（对齐酒馆原生 worldInfoCache，实现 0ms 瞬间秒开）
 */
export async function getCachedWorldBookData(name: string): Promise<WorldInfoData | null> {
  if (!name) return null;
  try {
    const hostWI = await getHostWorldInfo();
    if (hostWI?.worldInfoCache?.has?.(name)) {
      const cached = hostWI.worldInfoCache.get(name);
      if (cached && typeof cached === 'object' && cached.entries && typeof cached.entries === 'object') {
        return JSON.parse(JSON.stringify(cached));
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function setCachedWorldBookData(name: string, data: WorldInfoData): void {
  if (!name || !data) return;
  try {
    const hostWI = host.SillyTavern?.getContext?.()?.worldInfo;
    if (hostWI?.worldInfoCache?.set) {
      hostWI.worldInfoCache.set(name, JSON.parse(JSON.stringify(data)));
    }
  } catch {
    /* ignore */
  }
}

export function invalidateWorldBookCache(name?: string): void {
  try {
    const hostWI = host.SillyTavern?.getContext?.()?.worldInfo;
    if (name) {
      hostWI?.worldInfoCache?.delete?.(name);
    } else {
      hostWI?.worldInfoCache?.clear?.();
    }
  } catch {
    /* ignore */
  }
}

/**
 * 获取所有世界书名称列表（优先读取酒馆内存中的已就绪列表，实现 0ms 秒开）
 * 当 force 为 true 时强制刷新后端与原生列表
 */
export async function fetchWorldBookList(force = false): Promise<string[]> {
  const hostWI = await getHostWorldInfo();

  if (!force && Array.isArray(hostWI?.world_names) && hostWI.world_names.length > 0) {
    return [...hostWI.world_names];
  }

  // 若要求强刷，先促使原生更新其内部列表
  if (force && typeof hostWI?.updateWorldInfoList === 'function') {
    try {
      await hostWI.updateWorldInfoList();
      if (Array.isArray(hostWI.world_names) && hostWI.world_names.length > 0) {
        return [...hostWI.world_names];
      }
    } catch {
      /* fallback to api */
    }
  }

  try {
    const res = await hostFetch('/api/worldinfo/list', {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({}),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        const list = data.map((item: any) => (typeof item === 'string' ? item : item.file_id || item.name)).filter(Boolean);
        // 同步更新 hostWI.world_names 保持原生与插件一致
        if (hostWI && Array.isArray(hostWI.world_names)) {
          hostWI.world_names.length = 0;
          hostWI.world_names.push(...list);
        }
        return list;
      }
    }
  } catch (err) {
    console.warn('[Lorebook] /api/worldinfo/list failed, trying fallback...', err);
  }

  // 降级回退：通过 /api/settings/get 获取
  try {
    const res = await hostFetch('/api/settings/get', {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({}),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.world_names)) {
        if (hostWI && Array.isArray(hostWI.world_names)) {
          hostWI.world_names.length = 0;
          hostWI.world_names.push(...data.world_names);
        }
        return data.world_names;
      }
    }
  } catch (err) {
    console.error('[Lorebook] Failed to fetch world book list:', err);
  }

  if (Array.isArray(hostWI?.world_names)) {
    return [...hostWI.world_names];
  }

  return [];
}

/**
 * 读取单本世界书的详细数据
 * 优先读取宿主原生的 in-memory worldInfoCache，实现 0ms 瞬间秒开；若无则发起网络加载
 */
export async function fetchWorldBookData(name: string, force = false): Promise<WorldInfoData | null> {
  if (!name) return null;

  if (!force) {
    try {
      const hostWI = await getHostWorldInfo();
      if (hostWI?.worldInfoCache?.has?.(name)) {
        const cached = hostWI.worldInfoCache.get(name);
        if (cached && typeof cached === 'object' && cached.entries && typeof cached.entries === 'object') {
          return JSON.parse(JSON.stringify(cached));
        }
      }
    } catch (err) {
      console.debug('[Lorebook] Check host worldInfoCache failed:', err);
    }
  }

  try {
    const res = await hostFetch('/api/worldinfo/get', {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ name }),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data !== 'object') return null;
    if (!data.entries || typeof data.entries !== 'object') {
      data.entries = {};
    }
    const result = data as WorldInfoData;

    try {
      const hostWI = await getHostWorldInfo();
      if (hostWI?.worldInfoCache?.set) {
        hostWI.worldInfoCache.set(name, structuredClone(result));
      }
    } catch {
      /* ignore */
    }

    return result;
  } catch (err) {
    console.error(`[Lorebook] Failed to load worldbook: ${name}`, err);
    return null;
  }
}

/**
 * 极速读取单本世界书的原始 JSON 字符串（专用于导出，避免多余的 JSON.parse / 深拷贝开销）
 */
export async function fetchWorldBookRawJson(name: string): Promise<string | null> {
  if (!name) return null;
  try {
    const hostWI = await getHostWorldInfo();
    if (hostWI?.worldInfoCache?.has?.(name)) {
      const cached = hostWI.worldInfoCache.get(name);
      if (cached && typeof cached === 'object' && cached.entries && typeof cached.entries === 'object') {
        return JSON.stringify(cached, null, 2);
      }
    }
  } catch {
    /* ignore */
  }

  try {
    const res = await hostFetch('/api/worldinfo/get', {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ name }),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const text = await res.text();
    const trimmed = text.trim();
    if (!trimmed.startsWith('{')) return null;
    return trimmed;
  } catch (err) {
    console.error(`[Lorebook] Failed to fetch raw worldbook JSON: ${name}`, err);
    return null;
  }
}

export let lastInternalSaveTime = 0;

/**
 * 保存世界书并通知 ST 宿主刷新缓存与事件
 * 采用稳健的独立落盘设计：
 * 1. 直接请求酒馆后端 /api/worldinfo/edit，绝对不调用宿主原生 saveWorldInfo（避免全局 cancelDebounce 导致的多书/多处保存相互踩踏丢数据）
 * 2. 存盘成功后，立即同步更新酒馆宿主的 in-memory worldInfoCache（确保提示词生成与上下文扫描即时命中最新数据）
 * 3. 轻量刷新原生编辑器抽屉（若其正在打开）
 * 4. 触发 WORLDINFO_UPDATED 事件通知酒馆外部其他组件
 */
export async function saveWorldBookData(
  name: string,
  data: WorldInfoData,
  options?: { skipHostNotify?: boolean; alreadyPlain?: boolean; skipSort?: boolean },
): Promise<boolean> {
  if (!name || !data) return false;
  lastInternalSaveTime = Date.now();
  try {
    const ctx = getContext();
    const hostWI = await getHostWorldInfo();

    // 核心关键：将 Vue 3 的 Reactive Proxy 彻底转为纯净的 Plain JS Object
    // 若调用方已明确构造纯对象（如批量导入），直接复用跳过多余深拷贝
    const cleanData: WorldInfoData = options?.alreadyPlain ? data : JSON.parse(JSON.stringify(data));
    const bodyStr = JSON.stringify({ name, data: cleanData });

    // 注意：Chromium 对 keepalive 请求有 64KB 硬上限，超大会直接抛 Failed to fetch
    const useKeepalive = !options?.skipHostNotify && bodyStr.length < 60000;

    // 1. 直接向后端提交保存
    const res = await hostFetch('/api/worldinfo/edit', {
      method: 'POST',
      headers: getHeaders(),
      body: bodyStr,
      ...(useKeepalive ? { keepalive: true } : {}),
      cache: 'no-store',
    });
    if (!res.ok) {
      console.error(`[Lorebook] Save failed with HTTP ${res.status}`);
      return false;
    }

    // 2. 存盘成功后，立即将纯净对象写入宿主原生内存缓存（worldInfoCache）与 world_names
    if (hostWI?.worldInfoCache?.set) {
      try {
        hostWI.worldInfoCache.set(name, cleanData);
      } catch {
        /* ignore */
      }
    }
    if (Array.isArray(hostWI?.world_names) && !hostWI.world_names.includes(name)) {
      hostWI.world_names.push(name);
      if (!options?.skipSort) {
        hostWI.world_names.sort((a: string, b: string) => a.localeCompare(b));
      }
    }

    if (!options?.skipHostNotify) {
      // 3. 实时轻量通知酒馆原生世界书编辑器（若当前正在打开）
      try {
        if (typeof ctx?.reloadWorldInfoEditor === 'function') {
          ctx.reloadWorldInfoEditor(name);
        } else if (typeof hostWI?.reloadEditor === 'function') {
          hostWI.reloadEditor(name, false);
        }
      } catch {
        /* ignore */
      }

      // 4. 触发 ST 宿主事件，通知外部环境世界书已更新
      try {
        const eventEmitter = hostWI?.eventSource ?? ctx?.eventSource;
        const eventTypes = hostWI?.event_types ?? ctx?.eventTypes;
        const eventName = eventTypes?.WORLDINFO_UPDATED || 'worldinfo_updated';
        if (eventEmitter?.emit) {
          void eventEmitter.emit(eventName, name, cleanData);
        }
      } catch (err) {
        console.warn('[Lorebook] Non-fatal error emitting WORLDINFO_UPDATED:', err);
      }
    }

    return true;
  } catch (err) {
    console.error(`[Lorebook] Failed to save worldbook: ${name}`, err);
    return false;
  }
}

/**
 * 创建新世界书
 */
export async function createNewWorldBook(name: string): Promise<boolean> {
  const cleanName = name.trim();
  if (!cleanName) return false;
  const initialData: WorldInfoData = {
    entries: {},
  };
  return saveWorldBookData(cleanName, initialData);
}

/**
 * 强制同步宿主世界书列表，确保宿主内存、DOM 及事件与磁盘完全对齐（单次请求避免重复拉取）
 */
export async function syncHostWorldInfoList(): Promise<string[]> {
  const hostWI = await getHostWorldInfo();
  let list: string[] = [];

  if (typeof hostWI?.updateWorldInfoList === 'function') {
    try {
      await hostWI.updateWorldInfoList();
      if (Array.isArray(hostWI.world_names)) {
        list = [...hostWI.world_names];
      }
    } catch (err) {
      console.warn('[Lorebook] hostWI.updateWorldInfoList failed:', err);
    }
  }

  if (list.length === 0) {
    list = await fetchWorldBookList(false);
  }

  // 触发宿主世界书设置更新通知
  try {
    const ctx = getContext();
    const eventEmitter = hostWI?.eventSource ?? ctx?.eventSource;
    const eventTypes = hostWI?.event_types ?? ctx?.eventTypes;
    if (eventEmitter?.emit) {
      const eventName = eventTypes?.WORLDINFO_SETTINGS_UPDATED || 'worldinfo_settings_updated';
      void eventEmitter.emit(eventName);
    }
  } catch {
    /* ignore */
  }

  return list;
}

/**
 * 删除世界书并快速清理内存与原生状态
 * 直接请求 /api/worldinfo/delete 并做内存清理，避免调用原生 deleteWorldInfo 导致每删一本书都触发全量 settings 拉取和原生编辑器重绘
 */
export async function deleteWorldBook(
  name: string,
  syncHost = true,
  options?: { skipDomUpdate?: boolean; skipArrayCleanup?: boolean },
): Promise<boolean> {
  if (!name) return false;
  try {
    const ctx = getContext();
    const hostWI = await getHostWorldInfo();

    // 1. 直接调用后端删除接口（最快、无多余副作用）
    const res = await hostFetch('/api/worldinfo/delete', {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ name }),
    });
    if (!res.ok) return false;

    // 2. 内存与缓存即时清理
    invalidateWorldBookCache(name);
    if (hostWI?.worldInfoCache?.delete) {
      try {
        hostWI.worldInfoCache.delete(name);
      } catch {
        /* ignore */
      }
    }

    if (!options?.skipArrayCleanup) {
      if (Array.isArray(hostWI?.world_names)) {
        const wIdx = hostWI.world_names.indexOf(name);
        if (wIdx !== -1) {
          hostWI.world_names.splice(wIdx, 1);
        }
      }

      // 3. 从全局已选原生列表中移除
      if (Array.isArray(hostWI?.selected_world_info)) {
        const idx = hostWI.selected_world_info.indexOf(name);
        if (idx !== -1) {
          hostWI.selected_world_info.splice(idx, 1);
          if (typeof hostWI?.saveSettingsDebounced === 'function') {
            hostWI.saveSettingsDebounced();
          } else if (typeof ctx?.saveSettingsDebounced === 'function') {
            ctx.saveSettingsDebounced();
          }
        }
      }
    }

    // 4. 轻量移除原生 DOM 中的对应 <option>（批量模式跳过，结束后一次性单遍清理）
    if (!options?.skipDomUpdate) {
      try {
        doc
          .querySelectorAll<HTMLOptionElement>('#world_info option, #world_editor_select option, #character_world option')
          .forEach(el => {
            if ((el.textContent || '').trim() === name || el.value === name) {
              el.remove();
            }
          });
      } catch {
        /* ignore */
      }
    }

    // 5. 异步通知宿主同步列表（不阻塞当前 UI 响应）
    if (syncHost) {
      void syncHostWorldInfoList();
    }

    return true;
  } catch (err) {
    console.error(`[Lorebook] Failed to delete worldbook: ${name}`, err);
    return false;
  }
}

/**
 * 批量删除多本世界书（滑动窗口 8 并发请求后端，结束后单遍清理内存与 DOM，零重复遍历）
 */
export async function batchDeleteWorldBooks(
  names: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ success: number; failed: number; deletedNames: string[] }> {
  let success = 0;
  let failed = 0;
  let completed = 0;
  const deletedNames: string[] = [];
  const total = names.length;

  await runWithConcurrency(names, 8, async name => {
    const ok = await deleteWorldBook(name, false, { skipDomUpdate: true, skipArrayCleanup: true });
    completed++;
    if (ok) {
      success++;
      deletedNames.push(name);
    } else {
      failed++;
    }
    onProgress?.(completed, total);
  });

  if (success > 0) {
    const deletedSet = new Set(deletedNames);
    const ctx = getContext();
    const hostWI = await getHostWorldInfo();

    // 单遍过滤宿主数组
    if (Array.isArray(hostWI?.world_names)) {
      const remaining = hostWI.world_names.filter((n: string) => !deletedSet.has(n));
      hostWI.world_names.length = 0;
      hostWI.world_names.push(...remaining);
    }

    if (Array.isArray(hostWI?.selected_world_info)) {
      const beforeLen = hostWI.selected_world_info.length;
      const remainingSel = hostWI.selected_world_info.filter((n: string) => !deletedSet.has(n));
      if (remainingSel.length !== beforeLen) {
        hostWI.selected_world_info.length = 0;
        hostWI.selected_world_info.push(...remainingSel);
        if (typeof hostWI?.saveSettingsDebounced === 'function') {
          hostWI.saveSettingsDebounced();
        } else if (typeof ctx?.saveSettingsDebounced === 'function') {
          ctx.saveSettingsDebounced();
        }
      }
    }

    // 单遍清理原生 DOM <option>
    try {
      doc
        .querySelectorAll<HTMLOptionElement>('#world_info option, #world_editor_select option, #character_world option')
        .forEach(el => {
          const txt = (el.textContent || '').trim();
          if (deletedSet.has(txt) || deletedSet.has(el.value)) {
            el.remove();
          }
        });
    } catch {
      /* ignore */
    }

    void syncHostWorldInfoList();
  }
  return { success, failed, deletedNames };
}

/**
 * 规范化导入的世界书原始数据，全面兼容各类标准格式：
 * 1. 标准 SillyTavern 字典格式（{ entries: { "0": {...} } }）
 * 2. Character Book (V2 规范，entries 为数组，包含 keys, id, comment 等)
 * 3. 角色卡嵌入式世界书（character_book 或 data.character_book）
 * 4. NovelAI / Agnai / Risu 格式
 * 5. 纯条目数组（[ {...}, {...} ]）
 */
export function normalizeWorldBookData(raw: any, hostWI?: any): WorldInfoData | null {
  if (!raw || typeof raw !== 'object') return null;

  let parsed = raw;

  // 1. 如果包含角色卡嵌入式世界书 (character_book / data.character_book)
  if (parsed.character_book && typeof parsed.character_book === 'object') {
    parsed = parsed.character_book;
  } else if (parsed.data?.character_book && typeof parsed.data.character_book === 'object') {
    parsed = parsed.data.character_book;
  }

  // 2. 尝试调用酒馆原生转换函数转换第三方世界书格式
  if (parsed.lorebookVersion !== undefined && typeof hostWI?.convertNovelLorebook === 'function') {
    try {
      parsed = hostWI.convertNovelLorebook(parsed);
    } catch (e) {
      console.warn('[Lorebook] convertNovelLorebook failed:', e);
    }
  } else if (parsed.kind === 'memory' && typeof hostWI?.convertAgnaiMemoryBook === 'function') {
    try {
      parsed = hostWI.convertAgnaiMemoryBook(parsed);
    } catch (e) {
      console.warn('[Lorebook] convertAgnaiMemoryBook failed:', e);
    }
  } else if (parsed.type === 'risu' && typeof hostWI?.convertRisuLorebook === 'function') {
    try {
      parsed = hostWI.convertRisuLorebook(parsed);
    } catch (e) {
      console.warn('[Lorebook] convertRisuLorebook failed:', e);
    }
  }

  // 3. 如果原生 convertCharacterBook 可用，且 entries 是数组（典型 Character Book V2 规范）
  if (Array.isArray(parsed.entries) && typeof hostWI?.convertCharacterBook === 'function') {
    try {
      const converted = hostWI.convertCharacterBook(parsed);
      if (converted && converted.entries && typeof converted.entries === 'object' && !Array.isArray(converted.entries)) {
        return converted as WorldInfoData;
      }
    } catch (e) {
      console.warn('[Lorebook] convertCharacterBook failed:', e);
    }
  }

  // 4. 标准酒馆字典格式：{ entries: { "0": {...}, "1": {...} } }（确保 entries 不是 Array 且每个条目符合模板）
  if (parsed.entries && typeof parsed.entries === 'object' && !Array.isArray(parsed.entries)) {
    const finalEntries: Record<string | number, WorldInfoEntry> = {};
    for (const [key, item] of Object.entries(parsed.entries)) {
      if (item && typeof item === 'object') {
        const rawUid = (item as any).uid !== undefined ? Number((item as any).uid) : Number(key);
        const uid = isNaN(rawUid) ? 0 : rawUid;
        finalEntries[uid] = {
          ...createEntryTemplate(uid),
          ...(item as any),
          uid,
        };
      }
    }
    return {
      ...parsed,
      entries: finalEntries,
    };
  }

  // 5. 数组形式的条目：无论是 parsed.entries 是数组，还是 parsed 本身就是数组
  const rawList: any[] | null = Array.isArray(parsed.entries)
    ? parsed.entries
    : Array.isArray(parsed)
      ? parsed
      : null;

  if (rawList) {
    const finalEntries: Record<string | number, WorldInfoEntry> = {};
    rawList.forEach((item: any, index: number) => {
      if (!item || typeof item !== 'object') return;
      const uid = item.uid !== undefined ? Number(item.uid) : (item.id !== undefined ? Number(item.id) : index);
      const key = Array.isArray(item.key)
        ? item.key
        : Array.isArray(item.keys)
          ? item.keys
          : (typeof item.key === 'string' ? [item.key] : []);
      const keysecondary = Array.isArray(item.keysecondary)
        ? item.keysecondary
        : Array.isArray(item.secondary_keys)
          ? item.secondary_keys
          : (typeof item.keysecondary === 'string' ? [item.keysecondary] : []);
      const comment = item.comment ?? item.name ?? '新词条';
      const content = item.content ?? item.text ?? '';
      const order = item.order ?? item.insertion_order ?? 100;
      const disable = item.disable !== undefined ? Boolean(item.disable) : (item.enabled !== undefined ? !item.enabled : false);
      const constant = item.constant !== undefined ? Boolean(item.constant) : false;
      const selective = item.selective !== undefined ? Boolean(item.selective) : true;

      finalEntries[uid] = {
        ...createEntryTemplate(uid),
        ...item,
        uid,
        key,
        keysecondary,
        comment,
        content,
        order,
        disable,
        constant,
        selective,
      };
    });

    return {
      ...parsed,
      entries: finalEntries,
    };
  }

  // 6. 兜底空世界书
  if (typeof parsed === 'object') {
    return {
      ...parsed,
      entries: {},
    };
  }

  return null;
}

/**
 * 从 JSON 对象或文本中解析世界书数据并保存
 */
export async function importWorldBookFromJson(
  name: string,
  content: string | object,
  options?: { skipHostNotify?: boolean; skipSort?: boolean },
): Promise<boolean> {
  const cleanName = name.trim();
  if (!cleanName) return false;

  let parsed: any;
  if (typeof content === 'string') {
    try {
      parsed = JSON.parse(content);
    } catch (err) {
      console.error(`[Lorebook] Failed to parse JSON for "${cleanName}":`, err);
      return false;
    }
  } else {
    parsed = content;
  }

  const hostWI = await getHostWorldInfo();
  const normalizedData = normalizeWorldBookData(parsed, hostWI);
  if (!normalizedData) {
    console.error(`[Lorebook] Invalid worldbook format for "${cleanName}"`);
    return false;
  }

  return saveWorldBookData(cleanName, normalizedData, { ...options, alreadyPlain: true });
}

/**
 * 重命名世界书：在新名称下写入数据，并移除旧世界书
 */
export async function renameWorldBook(oldName: string, newName: string, data: WorldInfoData): Promise<boolean> {
  const cleanOld = oldName.trim();
  const cleanNew = newName.trim();
  if (!cleanOld || !cleanNew || cleanOld === cleanNew) return false;

  // 1. 保存到新名称
  const saveOk = await saveWorldBookData(cleanNew, data);
  if (!saveOk) return false;

  // 2. 删除旧名称
  await deleteWorldBook(cleanOld, false);

  // 3. 后台同步宿主世界书列表
  void syncHostWorldInfoList();

  return true;
}

export interface BoundWorldBooks {
  character: string[];
  characterPrimary: string;
  characterAux: string[];
  chat: string[];
  global: string[];
  hasCharacter: boolean;
  characterName: string;
  hasChat: boolean;
}

/**
 * 探测与当前角色卡（主世界书 + 附加世界书）、当前聊天以及全局绑定的世界书
 */
export function getBoundWorldBooks(): BoundWorldBooks {
  const result: BoundWorldBooks = {
    character: [],
    characterPrimary: '',
    characterAux: [],
    chat: [],
    global: [],
    hasCharacter: false,
    characterName: '',
    hasChat: false,
  };

  const ctx = getContext();
  if (!ctx) return result;

  // 1. 角色卡绑定世界书（主世界书 + 附加世界书）
  try {
    const chid = ctx.characterId;
    if (chid !== undefined && chid !== null && chid !== '' && ctx.characters && ctx.characters[chid as any]) {
      const char = ctx.characters[chid as any] as any;
      result.hasCharacter = true;
      result.characterName = char.name || char.data?.name || '';

      const worldName = char.data?.extensions?.world || char.world;
      if (worldName && typeof worldName === 'string') {
        result.characterPrimary = worldName;
        result.character.push(worldName);
      }

      const fileName = typeof char.avatar === 'string' ? char.avatar.replace(/\.[^/.]+$/, '') : '';
      const charLore =
        cachedHostWI?.world_info?.charLore ||
        ctx.world_info?.charLore ||
        host.world_info?.charLore;
      if (Array.isArray(charLore)) {
        const extra = charLore.find(
          (e: any) =>
            (fileName && e.name === fileName) ||
            (char.avatar && e.name === char.avatar) ||
            (char.name && e.name === char.name),
        );
        if (extra && Array.isArray(extra.extraBooks)) {
          for (const b of extra.extraBooks) {
            if (b && typeof b === 'string') {
              if (!result.characterAux.includes(b)) result.characterAux.push(b);
              if (!result.character.includes(b)) result.character.push(b);
            }
          }
        }
      }
    }
  } catch (err) {
    console.debug('[Lorebook] Error reading character bound books:', err);
  }

  // 2. 当前聊天绑定世界书
  try {
    const chatId = ctx.getCurrentChatId?.();
    result.hasChat = Boolean(chatId);
    const chatMeta = ctx.chatMetadata;
    if (chatMeta) {
      const wi = chatMeta.world_info || chatMeta['world_info'];
      if (typeof wi === 'string' && wi) {
        result.chat.push(wi);
      } else if (Array.isArray(wi)) {
        for (const b of wi) {
          if (typeof b === 'string' && b && !result.chat.includes(b)) result.chat.push(b);
        }
      }
    }
  } catch (err) {
    console.debug('[Lorebook] Error reading chat bound books:', err);
  }

  // 3. 全局生效世界书
  try {
    const globalSelect =
      cachedHostWI?.selected_world_info ||
      cachedHostWI?.world_info?.globalSelect ||
      ctx.world_info?.globalSelect ||
      host.world_info?.globalSelect ||
      host.selected_world_info;
    if (Array.isArray(globalSelect)) {
      for (const b of globalSelect) {
        if (typeof b === 'string' && b && !result.global.includes(b)) result.global.push(b);
      }
    } else {
      // DOM 回退探测
      const checkedOpts = doc.querySelectorAll<HTMLOptionElement>('#world_info option:checked');
      checkedOpts.forEach(opt => {
        const name = (opt.textContent || opt.text || '').trim();
        if (name && !result.global.includes(name)) {
          result.global.push(name);
        }
      });
    }
  } catch (err) {
    console.debug('[Lorebook] Error reading global bound books:', err);
  }

  return result;
}

/**
 * 绑定 / 解绑角色卡主世界书（对齐酒馆原生 data.extensions.world 与 #character_world）
 */
export async function setCharacterPrimaryWorldBook(bookName: string, bind?: boolean): Promise<{ ok: boolean; bound: boolean; message: string }> {
  const ctx = getContext();
  const chid = ctx?.characterId;
  if (!ctx || chid === undefined || chid === null || chid === '' || !ctx.characters?.[chid as any]) {
    return { ok: false, bound: false, message: '当前未选中任何角色卡' };
  }

  const char = ctx.characters[chid as any] as any;
  const currentPrimary = char.data?.extensions?.world || char.world || '';
  const shouldBind = bind !== undefined ? bind : currentPrimary !== bookName;
  const targetWorld = shouldBind ? bookName : '';

  try {
    const hostWI = await getHostWorldInfo();

    // 1. 更新内存中的角色卡对象
    if (!char.data) char.data = {};
    if (!char.data.extensions) char.data.extensions = {};
    char.data.extensions.world = targetWorld;
    char.world = targetWorld;

    // 2. 调用酒馆官方 writeExtensionField 写回服务端与 json_data
    if (typeof ctx.writeExtensionField === 'function') {
      await ctx.writeExtensionField(chid, 'world', targetWorld);
    } else {
      const res = await hostFetch('/api/characters/merge-attributes', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          avatar: char.avatar,
          data: {
            extensions: {
              world: targetWorld,
            },
          },
        }),
      });
      if (!res.ok) {
        return { ok: false, bound: !shouldBind, message: '保存角色卡绑定失败' };
      }
    }

    // 3. 同步更新酒馆原生 DOM 与世界书图标高亮状态
    try {
      $('#character_world').val(targetWorld);
      if (typeof hostWI?.setWorldInfoButtonClass === 'function') {
        hostWI.setWorldInfoButtonClass(chid, Boolean(targetWorld));
      } else {
        $('#set_character_world, #world_button').toggleClass('world_set', Boolean(targetWorld));
      }
    } catch {
      /* ignore */
    }

    const charDisplayName = char.name || char.data?.name || '当前角色';
    return {
      ok: true,
      bound: shouldBind,
      message: shouldBind
        ? `已将《${bookName}》设为「${charDisplayName}」的主世界书`
        : `已解除「${charDisplayName}」的主世界书《${bookName}》`,
    };
  } catch (err) {
    console.error('[Lorebook] setCharacterPrimaryWorldBook error:', err);
    return { ok: false, bound: !shouldBind, message: '操作角色卡主世界书绑定时出错' };
  }
}

/**
 * 绑定 / 解绑角色卡附加世界书（对齐酒馆原生 world_info.charLore / extraBooks）
 */
export async function setCharacterAuxWorldBook(bookName: string, bind?: boolean): Promise<{ ok: boolean; bound: boolean; message: string }> {
  const ctx = getContext();
  const chid = ctx?.characterId;
  if (!ctx || chid === undefined || chid === null || chid === '' || !ctx.characters?.[chid as any]) {
    return { ok: false, bound: false, message: '当前未选中任何角色卡' };
  }

  const char = ctx.characters[chid as any] as any;
  const fileName = typeof char.avatar === 'string' ? char.avatar.replace(/\.[^/.]+$/, '') : '';
  if (!fileName) {
    return { ok: false, bound: false, message: '无法获取当前角色卡文件名标识' };
  }

  try {
    const hostWI = await getHostWorldInfo();
    const wiObj = hostWI?.world_info || ctx.world_info || (window as any).world_info;
    const charLore: Array<{ name: string; extraBooks: string[] }> = Array.isArray(wiObj?.charLore)
      ? wiObj.charLore
      : [];

    const existingIdx = charLore.findIndex(
      (e: any) =>
        e.name === fileName ||
        (char.avatar && e.name === char.avatar) ||
        (char.name && e.name === char.name),
    );
    const currentBooks: string[] =
      existingIdx !== -1 && Array.isArray(charLore[existingIdx].extraBooks)
        ? [...charLore[existingIdx].extraBooks]
        : [];

    const isCurrentlyBound = currentBooks.includes(bookName);
    const shouldBind = bind !== undefined ? bind : !isCurrentlyBound;

    const nextBooks = shouldBind
      ? Array.from(new Set([...currentBooks, bookName]))
      : currentBooks.filter(b => b !== bookName);

    // 优先调用酒馆原生 charSetAuxWorlds
    if (typeof hostWI?.charSetAuxWorlds === 'function') {
      // 如果旧记录用的是 char.avatar 或 char.name 而非标准 fileName，先清理旧项防止残留
      if (existingIdx !== -1 && charLore[existingIdx].name !== fileName) {
        charLore.splice(existingIdx, 1);
      }
      hostWI.charSetAuxWorlds(fileName, nextBooks);
    } else if (wiObj && typeof wiObj === 'object') {
      if (nextBooks.length === 0) {
        if (existingIdx !== -1) charLore.splice(existingIdx, 1);
      } else if (existingIdx === -1) {
        charLore.push({ name: fileName, extraBooks: nextBooks });
      } else {
        charLore[existingIdx] = { name: fileName, extraBooks: nextBooks };
      }
      wiObj.charLore = charLore;
      ctx.saveSettingsDebounced?.();
    }

    const charDisplayName = char.name || char.data?.name || '当前角色';
    return {
      ok: true,
      bound: shouldBind,
      message: shouldBind
        ? `已将《${bookName}》添加为「${charDisplayName}」的附加世界书`
        : `已将《${bookName}》从「${charDisplayName}」的附加世界书中移除`,
    };
  } catch (err) {
    console.error('[Lorebook] setCharacterAuxWorldBook error:', err);
    return { ok: false, bound: false, message: '操作附加世界书绑定时出错' };
  }
}

/**
 * 绑定 / 解绑当前聊天会话世界书（对齐酒馆原生 chat_metadata['world_info']）
 */
export async function setChatWorldBook(bookName: string, bind?: boolean): Promise<{ ok: boolean; bound: boolean; message: string }> {
  const ctx = getContext();
  const chatId = ctx?.getCurrentChatId?.();
  if (!ctx || !chatId || !ctx.chatMetadata) {
    return { ok: false, bound: false, message: '当前未打开任何有效聊天会话' };
  }

  const currentChatBook = ctx.chatMetadata['world_info'] || ctx.chatMetadata.world_info || '';
  const isCurrentlyBound = currentChatBook === bookName;
  const shouldBind = bind !== undefined ? bind : !isCurrentlyBound;

  try {
    if (shouldBind) {
      ctx.chatMetadata['world_info'] = bookName;
      try {
        $('.chat_lorebook_button').addClass('world_set');
      } catch {
        /* ignore */
      }
    } else {
      delete ctx.chatMetadata['world_info'];
      try {
        $('.chat_lorebook_button').removeClass('world_set');
      } catch {
        /* ignore */
      }
    }

    if (typeof ctx.saveMetadata === 'function') {
      await ctx.saveMetadata();
    } else if (typeof ctx.saveMetadataDebounced === 'function') {
      ctx.saveMetadataDebounced();
    }

    return {
      ok: true,
      bound: shouldBind,
      message: shouldBind
        ? `已将《${bookName}》绑定到当前聊天会话`
        : `已解除当前聊天会话绑定的《${bookName}》`,
    };
  } catch (err) {
    console.error('[Lorebook] setChatWorldBook error:', err);
    return { ok: false, bound: !shouldBind, message: '操作聊天会话世界书绑定时出错' };
  }
}

/**
 * 绑定 / 解绑全局世界书（对齐酒馆原生 selected_world_info 与 #world_info）
 */
export async function setGlobalWorldBook(bookName: string, bind?: boolean): Promise<{ ok: boolean; bound: boolean; message: string }> {
  const ctx = getContext();
  if (!ctx) {
    return { ok: false, bound: false, message: '酒馆上下文尚未就绪' };
  }

  try {
    const hostWI = await getHostWorldInfo();
    const currentGlobal = getBoundWorldBooks().global;
    const isCurrentlyBound = currentGlobal.includes(bookName);
    const shouldBind = bind !== undefined ? bind : !isCurrentlyBound;

    // 1. 同步更新酒馆原生 DOM #world_info 选项选中态
    let domUpdated = false;
    try {
      const worldSelect = doc.querySelector<HTMLSelectElement>('#world_info');
      if (worldSelect) {
        Array.from(worldSelect.options).forEach(opt => {
          const text = (opt.textContent || opt.text || '').trim();
          if (text === bookName) {
            opt.selected = shouldBind;
            domUpdated = true;
          }
        });
      }
    } catch {
      /* ignore */
    }

    // 2. 若原生 #world_info 匹配成功且支持触发原生 onWorldInfoChange，则调用以同步原生内部变量、保存及事件
    if (domUpdated && typeof hostWI?.onWorldInfoChange === 'function') {
      hostWI.onWorldInfoChange('__notSlashCommand__');
    } else if (domUpdated) {
      try {
        $('#world_info').trigger('change');
      } catch {
        /* ignore */
      }
    }

    // 3. 双保险：确保 hostWI.selected_world_info 数组与 world_info.globalSelect 精确一致
    if (Array.isArray(hostWI?.selected_world_info)) {
      const idx = hostWI.selected_world_info.indexOf(bookName);
      if (shouldBind && idx === -1) {
        hostWI.selected_world_info.push(bookName);
      } else if (!shouldBind && idx !== -1) {
        hostWI.selected_world_info.splice(idx, 1);
      }
      if (hostWI.world_info && typeof hostWI.world_info === 'object') {
        hostWI.world_info.globalSelect = [...hostWI.selected_world_info];
      }
    }

    ctx.saveSettingsDebounced?.();

    try {
      const eventEmitter = hostWI?.eventSource ?? ctx.eventSource;
      const eventTypes = hostWI?.event_types ?? ctx.eventTypes;
      if (eventEmitter?.emit) {
        const eventName = eventTypes?.WORLDINFO_SETTINGS_UPDATED || 'worldinfo_settings_updated';
        void eventEmitter.emit(eventName);
      }
    } catch {
      /* ignore */
    }

    return {
      ok: true,
      bound: shouldBind,
      message: shouldBind
        ? `已开启全局世界书《${bookName}》`
        : `已取消全局世界书《${bookName}》`,
    };
  } catch (err) {
    console.error('[Lorebook] setGlobalWorldBook error:', err);
    return { ok: false, bound: false, message: '操作全局世界书绑定时出错' };
  }
}

/**
 * 寻找可用的最小 UID
 */
export function getFreeUid(data: WorldInfoData): number {
  const existingUids = new Set(
    Object.keys(data.entries).map(k => Number(k)).filter(n => !Number.isNaN(n)),
  );
  let next = 0;
  while (existingUids.has(next)) {
    next++;
  }
  return next;
}

/**
 * 构造一个符合 ST 标准的空条目模版
 */
export function createEntryTemplate(uid: number): WorldInfoEntry {
  return {
    uid,
    key: [],
    keysecondary: [],
    comment: '新词条',
    content: '',
    constant: false,
    selective: true,
    selectiveLogic: 0,
    addMemo: false,
    order: 100,
    position: 0,
    disable: false,
    excludeRecursion: false,
    preventRecursion: false,
    delayUntilRecursion: 0,
    probability: 100,
    useProbability: true,
    depth: 4,
    display_group: '',
    group: '',
    groupOverride: false,
    groupWeight: 100,
    scanDepth: null,
    caseSensitive: null,
    matchWholeWords: null,
    useGroupScoring: null,
    automationId: '',
    role: 0,
    vectorized: false,
    sticky: 0,
    cooldown: 0,
    delay: 0,
    displayIndex: uid,
  };
}
