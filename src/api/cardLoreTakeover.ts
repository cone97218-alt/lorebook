import { getContext } from '@/st/context';
import { host, hostDynamicImport, getHostJQuery } from '@/st/host';
import { fetchWorldBookData, saveWorldBookData } from '@/api/lorebook';
import { toast } from '@/st/toast';
import { ui } from '@/state/ui';
import {
  openCardLoreUpdate,
  convertCardBookToIncoming,
  cardLoreUpdateState,
} from '@/state/cardLoreUpdate';

/**
 * 角色卡更新世界书接管器
 *
 * 覆盖三条原生覆盖路径：
 * 1. 酒馆原生弹窗（checkEmbeddedWorld / importEmbeddedWorldInfo）
 *    → 包装 Popup.prototype.show，命中「内嵌世界书导入/覆盖确认」且目标同名书已存在时，
 *      不展示原生弹窗并返回取消，让原生流程直接 return（不写盘），改由本插件弹出对比弹窗。
 * 2. 酒馆助手优化项「使用[替换/更新角色卡]功能时更新世界书」
 *    → 捕获 #character_replace_file 点击 + CHAT_CHANGED 武装，
 *      拦下随后发往 /api/worldinfo/edit 的静默覆盖请求：不发请求、还原被提前写脏的缓存、
 *      返回伪 200 让酒馆助手后续流程照常完成，改由本插件弹出对比弹窗。
 * 3. TauriTavern 世界书冲突弹窗（World/Lorebook conflict：使用新版 / 两者并存 / 保留当前）
 *    → 命中该弹窗时不展示原生弹窗，弹出本插件对比弹窗，并把用户选择映射回原生的按钮结果；
 *      选择「应用」时让原生按「使用新版」走服务端解析，并在解析响应返回前用合并后的数据覆盖写入，
 *      使后续原生同步读到的是合并结果；同时抑制酒馆助手随后的二次静默覆盖。
 */

const CONFIRM_TYPE_FALLBACK = 2;
const EDIT_URL_RE = /\/api\/worldinfo\/edit(?:\?|$)/;
const RESOLVE_CONFLICT_URL_RE = /\/api\/characters\/resolve-lorebook-conflict(?:\?|$)/;
const CUSTOM1_FALLBACK = 1001;
const CUSTOM2_FALLBACK = 1002;
const CUSTOM3_FALLBACK = 1003;

interface ArmedState {
  clickedAt: number;
  expiresAt: number;
  ready: boolean;
  chid: number | null;
  expectedNames: string[];
}

interface NativeHit {
  chid: number;
  charName: string;
  bookName: string;
  book: any;
}

interface TauriConflictHit {
  worldName: string;
  embeddedName: string;
  variant: 'replace' | 'new-chat';
  avatar: string;
  chid: number;
  /** 原生「使用新版 / 覆盖为内嵌」按钮的 result */
  applyResult: number;
  /** 原生「保留当前」按钮的 result */
  cancelResult: number;
}

let disposed = false;
let initToken = 0;
let popupPatch: { proto: any; original: (...args: any[]) => any } | null = null;
let fetchPatch: { original: any; wrapper: any } | null = null;
let clickAbort: AbortController | null = null;
let eventOff: (() => void) | null = null;
let armed: ArmedState | null = null;
/** TauriTavern 冲突解析完成后，用合并结果覆盖服务端世界书的待写入数据 */
let pendingTauriMerge: { bookName: string; merged: any } | null = null;
/** 冲突流程结束后，抑制酒馆助手随后的二次静默覆盖（防覆盖合并结果） */
let suppressThSave: { names: Set<string>; until: number } | null = null;
/** 插件自身写入计数（避免被自己的拦截逻辑误伤） */
let internalSaveDepth = 0;

export async function initCardLoreTakeover(): Promise<void> {
  disposed = false;
  const token = ++initToken;
  installFetchHook();
  installReplaceClickCapture();
  installChatChangedListener();

  try {
    const mod = await hostDynamicImport('/scripts/popup.js');
    if (disposed || token !== initToken) return;
    const Popup = mod?.Popup;
    const proto = Popup?.prototype;
    if (proto && typeof proto.show === 'function') {
      const original = proto.show;
      const patched = function (this: any) {
        try {
          // TauriTavern 世界书冲突弹窗（优先级最高）
          const tauriHit = matchTauriConflictPrompt(this, mod);
          if (tauriHit) {
            return handleTauriConflict(this, tauriHit, original);
          }
          const hit = matchNativeEmbeddedPrompt(this, mod);
          if (hit) {
            // 原生弹窗不展示，直接返回取消（falsy），原生流程不会写盘
            // 保留 armed：紧随其后的 CHAT_CHANGED 会把 armed 升级为待命状态，
            // 用于拦截酒馆助手在同一轮 CHAT_CHANGED 里发出的静默覆盖请求
            const hitBook = hit.bookName;
            setTimeout(() => {
              if (armed && armed.expectedNames.includes(hitBook)) armed = null;
            }, 2500);
            void handleNativeHit(hit);
            return Promise.resolve(mod?.POPUP_RESULT?.CANCELLED ?? null);
          }
        } catch (err) {
          console.warn('[FluentLorebook] 原生弹窗拦截异常:', err);
        }
        return original.apply(this, arguments as any);
      };
      proto.show = patched;
      popupPatch = { proto, original };
    }
  } catch (err) {
    console.warn('[FluentLorebook] 加载 popup 模块失败，跳过原生弹窗接管:', err);
  }
}

export function disposeCardLoreTakeover(): void {
  disposed = true;
  initToken++;
  if (popupPatch) {
    try {
      popupPatch.proto.show = popupPatch.original;
    } catch {
      /* ignore */
    }
    popupPatch = null;
  }
  if (fetchPatch) {
    try {
      if (host.fetch === fetchPatch.wrapper) {
        host.fetch = fetchPatch.original;
      }
    } catch {
      /* ignore */
    }
    fetchPatch = null;
  }
  clickAbort?.abort();
  clickAbort = null;
  eventOff?.();
  eventOff = null;
  armed = null;
  pendingTauriMerge = null;
  suppressThSave = null;
  internalSaveDepth = 0;
}

// ---------------------------------------------------------------------------
// 路径 1：酒馆原生弹窗
// ---------------------------------------------------------------------------

function readImportChid(): number | null {
  try {
    const jq = getHostJQuery();
    const raw = jq?.('#import_character_info')?.data?.('chid');
    if (raw !== undefined && raw !== null && raw !== '' && raw !== -1) {
      const n = Number(raw);
      if (!Number.isNaN(n)) return n;
    }
  } catch {
    /* ignore */
  }
  const ctx = getContext();
  const cid = ctx?.characterId;
  if (cid !== undefined && cid !== null && cid !== '') {
    const n = Number(cid);
    if (!Number.isNaN(n)) return n;
  }
  return null;
}

function matchNativeEmbeddedPrompt(popupInst: any, mod: any): NativeHit | null {
  if (disposed || !ui.cardLoreTakeover) return null;
  const confirmType = mod?.POPUP_TYPE?.CONFIRM ?? CONFIRM_TYPE_FALLBACK;
  if (!popupInst || popupInst.type !== confirmType) return null;

  const ctx = getContext();
  if (!ctx) return null;

  const chid = readImportChid();
  if (chid === null) return null;
  const characters = (ctx.characters || (host as any).characters) as any[];
  const char = characters?.[chid];
  const book = char?.data?.character_book;
  if (!char || !book) return null;

  const bookName: string = book.name || `${char.name}'s Lorebook`;
  const worldNames: string[] = ctx.getWorldInfoNames?.() ?? [];
  // 只接管「覆盖已存在同名书」的场景；首次导入交给原生
  if (!worldNames.includes(bookName)) return null;

  const text = `${popupInst.content?.textContent || ''}\n${popupInst.body?.textContent || ''}`;
  const isEmbeddedPrompt =
    /embedded\s+World\/Lorebook/i.test(text) || /Would you like to import it now/i.test(text);
  const isImportConfirm =
    text.includes(bookName) &&
    /(import|导入)/i.test(text) &&
    (/(overwrite|覆盖)/i.test(text) || /(World\/Lorebook|世界书)/i.test(text));
  if (!isEmbeddedPrompt && !isImportConfirm) return null;

  return { chid, charName: char.name || '', bookName, book };
}

async function handleNativeHit(hit: NativeHit): Promise<void> {
  try {
    const incoming = await convertCardBookToIncoming(hit.book);
    if (!incoming) return;
    await openCardLoreUpdate({
      source: 'native',
      chid: hit.chid,
      characterName: hit.charName,
      bookName: hit.bookName,
      incoming,
    });
  } catch (err) {
    console.error('[FluentLorebook] 打开角色卡世界书对比失败:', err);
  }
}

// ---------------------------------------------------------------------------
// 路径 3：TauriTavern 世界书冲突弹窗
// ---------------------------------------------------------------------------

function extractRequestUrl(input: any): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  if (input && typeof input === 'object' && typeof input.url === 'string') return input.url;
  return '';
}

function extractRequestMethod(input: any, init?: any): string {
  return String(init?.method || (input && typeof input === 'object' ? input.method : '') || 'GET').toUpperCase();
}

function matchTauriConflictPrompt(popupInst: any, mod: any): TauriConflictHit | null {
  if (disposed || !ui.cardLoreTakeover) return null;
  const confirmType = mod?.POPUP_TYPE?.CONFIRM ?? CONFIRM_TYPE_FALLBACK;
  if (!popupInst || popupInst.type !== confirmType) return null;

  const buttons: any[] = Array.isArray(popupInst.customButtons) ? popupInst.customButtons : [];
  if (buttons.length < 2) return null;
  const results = new Set<number>(buttons.map(b => Number(b?.result)));
  const c1 = Number(mod?.POPUP_RESULT?.CUSTOM1 ?? CUSTOM1_FALLBACK);
  const c2 = Number(mod?.POPUP_RESULT?.CUSTOM2 ?? CUSTOM2_FALLBACK);
  const c3 = Number(mod?.POPUP_RESULT?.CUSTOM3 ?? CUSTOM3_FALLBACK);
  // 至少需要两个自定义按钮（原生确认框默认按钮不走这里）
  const customResultCount = [c1, c2, c3].filter(r => results.has(r)).length;
  if (customResultCount < 2) return null;

  const text = `${popupInst.content?.textContent || ''}\n${popupInst.body?.textContent || ''}`;
  const mentionsBook = /(世界\s*[/／]?\s*知识书|世界书|World\s*\/\s*Lorebook|Lorebook)/i.test(text);
  const mentionsConflict = /(conflict|冲突|不同|不一致|差异|differs|different|覆盖|overwrite|缺失|missing)/i.test(text);
  if (!mentionsBook || !mentionsConflict) return null;

  const ctx = getContext();
  if (!ctx) return null;
  const worldNames: string[] = ctx.getWorldInfoNames?.() ?? [];

  const codeEls = popupInst.content?.querySelectorAll ? Array.from(popupInst.content.querySelectorAll('code')) : [];
  const codes = (codeEls as any[])
    .map(el => String(el?.textContent || '').trim())
    .filter(Boolean);

  const chid = ctx.characterId;
  if (chid === undefined || chid === null || chid === '') return null;
  const characters = (ctx.characters || (host as any).characters) as any[];
  const current = characters?.[Number(chid)];
  const avatar = typeof current?.avatar === 'string' ? current.avatar : '';
  if (!avatar) return null;

  // 优先从弹窗 <code> 里取书名；取不到时回退到角色当前绑定的世界书
  let worldName = codes.length >= 1 ? codes[0] : '';
  if (!worldName || !worldNames.includes(worldName)) {
    worldName = String(current?.data?.extensions?.world || current?.world || '');
  }
  // 本地世界书缺失 / 不存在时没有可对比的旧数据，交回原生处理
  if (!worldName || !worldNames.includes(worldName)) return null;

  const embeddedName = codes.length >= 2 ? codes[1] : String(current?.data?.character_book?.name || worldName);

  // 按按钮文案识别「采用新版」与「保留当前」，兼容不同版本 / 本地化的措辞
  const btnText = (b: any) => String(b?.text || '');
  const applyBtn = buttons.find(b => /(use new|overwrite|改用新版|使用新版|新版更新|覆盖|更新为新版)/i.test(btnText(b)));
  const cancelBtn = buttons.find(b => /(keep current|save current|保留当前|保存当前|保留本地|保留)/i.test(btnText(b)));

  const hasC3 = results.has(c3);
  const variant: TauriConflictHit['variant'] = hasC3 ? 'replace' : 'new-chat';

  let applyResult: number | undefined = applyBtn ? Number(applyBtn.result) : undefined;
  let cancelResult: number | undefined = cancelBtn ? Number(cancelBtn.result) : undefined;

  // 文案没识别出来时，按 TauriTavern 标准按钮顺序兜底
  if (applyResult === undefined || cancelResult === undefined) {
    if (hasC3) {
      applyResult = applyResult ?? c1;
      cancelResult = cancelResult ?? c3;
    } else {
      applyResult = applyResult ?? c2;
      cancelResult = cancelResult ?? c1;
    }
  }
  if (!Number.isFinite(applyResult) || !Number.isFinite(cancelResult) || applyResult === cancelResult) {
    return null;
  }

  return {
    worldName,
    embeddedName,
    variant,
    avatar,
    chid: Number(chid),
    applyResult: Number(applyResult),
    cancelResult: Number(cancelResult),
  };
}

async function handleTauriConflict(
  popupInst: any,
  hit: TauriConflictHit,
  originalShow: (...args: any[]) => any,
): Promise<any> {
  // 已有其他对比弹窗占用时交回原生
  if (cardLoreUpdateState.visible) {
    return originalShow.apply(popupInst);
  }

  const armSuppression = () => {
    const names = new Set<string>();
    if (hit.worldName) names.add(hit.worldName);
    if (hit.embeddedName) names.add(hit.embeddedName);
    suppressThSave = { names, until: Date.now() + 30000 };
    armed = null;
  };

  try {
    const ctx = getContext();
    const headers = {
      'Content-Type': 'application/json',
      ...(ctx?.getRequestHeaders?.() ?? {}),
    };
    // 替换流程中内存里的角色数据可能尚未刷新，直接向服务端取最新角色卡（含新内嵌世界书）
    const res = await host.fetch('/api/characters/get', {
      method: 'POST',
      headers,
      body: JSON.stringify({ avatar_url: hit.avatar }),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`获取角色卡失败 (${res.status})`);
    const char = await res.json();
    const book = char?.data?.character_book || char?.character_book;
    if (!book) throw new Error('角色卡没有内嵌世界书');

    const incoming = await convertCardBookToIncoming(book);
    if (!incoming) throw new Error('解析内嵌世界书失败');

    const existing = await fetchWorldBookData(hit.worldName, true);
    if (!existing) throw new Error('读取当前世界书失败');

    let resolveDecision!: (v: 'apply' | 'cancel') => void;
    const decision = new Promise<'apply' | 'cancel'>(r => {
      resolveDecision = r;
    });

    const opened = await openCardLoreUpdate({
      source: 'tauri-conflict',
      chid: hit.chid,
      characterName: char?.name || '',
      bookName: hit.worldName,
      incoming,
      existingData: existing,
      external: {
        onApply: merged => {
          armSuppression();
          pendingTauriMerge = { bookName: hit.worldName, merged };
          resolveDecision('apply');
          return true;
        },
        onCancel: () => {
          armSuppression();
          pendingTauriMerge = null;
          resolveDecision('cancel');
        },
      },
    });

    if (!opened) {
      // 打开失败且没有停在错误态弹窗 → 回退原生弹窗
      if (!cardLoreUpdateState.visible) {
        pendingTauriMerge = null;
        suppressThSave = null;
        return originalShow.apply(popupInst);
      }
      // 停在错误态弹窗：等用户关闭（触发 onCancel）后按“保留当前”返回
    }

    const decisionValue = await decision;
    return decisionValue === 'apply' ? hit.applyResult : hit.cancelResult;
  } catch (err) {
    console.warn('[FluentLorebook] TauriTavern 世界书冲突接管失败，回退原生弹窗:', err);
    pendingTauriMerge = null;
    suppressThSave = null;
    return originalShow.apply(popupInst);
  }
}

// ---------------------------------------------------------------------------
// 路径 2：酒馆助手替换角色卡后静默覆盖
// ---------------------------------------------------------------------------

function installReplaceClickCapture(): void {
  if (clickAbort) return;
  clickAbort = new AbortController();
  host.document.addEventListener(
    'click',
    (e: MouseEvent) => {
      if (disposed || !ui.cardLoreTakeover) return;
      const target = e.target as Element | null;
      if (!target || typeof target.closest !== 'function') return;
      if (!target.closest('#character_replace_file')) return;
      const ctx = getContext();
      const chid = ctx?.characterId;
      armed = {
        clickedAt: Date.now(),
        expiresAt: Date.now() + 120000,
        ready: false,
        chid: chid !== undefined && chid !== null ? Number(chid) : null,
        expectedNames: [],
      };
    },
    { capture: true, signal: clickAbort.signal },
  );
}

function installChatChangedListener(): void {
  const ctx = getContext();
  const es = ctx?.eventSource;
  const eventName = ctx?.eventTypes?.CHAT_CHANGED || 'chat_changed';
  if (!es || typeof es.on !== 'function') return;
  const handler = () => {
    if (disposed || !armed || armed.ready) return;
    const c = getContext();
    const chid = c?.characterId;
    if (chid === undefined || chid === null || chid === '') return;
    const characters = c?.characters as any[];
    const char = characters?.[Number(chid)];
    const book = char?.data?.character_book;
    if (!char || !book) {
      armed = null;
      return;
    }
    const avatarBase = typeof char.avatar === 'string' ? char.avatar.replace(/\.png$/i, '') : '';
    const names = new Set<string>();
    if (book.name) names.add(String(book.name));
    if (char.name) names.add(`${char.name}'s Lorebook`);
    if (avatarBase) names.add(`${avatarBase}'s Lorebook`);
    armed = {
      ...armed,
      ready: true,
      chid: Number(chid),
      expectedNames: [...names],
      expiresAt: Date.now() + 20000,
    };
  };
  es.on(eventName, handler);
  eventOff = () => {
    try {
      es.off?.(eventName, handler);
      (es as any).removeListener?.(eventName, handler);
    } catch {
      /* ignore */
    }
  };
}

function installFetchHook(): void {
  if (fetchPatch) return;
  const original = host.fetch;
  if (typeof original !== 'function') return;
  const wrapper = function (this: any, input: any, init?: any) {
    try {
      const intercepted = tryInterceptWorldEdit(input, init);
      if (intercepted) return intercepted;
      const tauriResolve = tryInterceptTauriResolve(input, init);
      if (tauriResolve) return tauriResolve;
    } catch (err) {
      console.warn('[FluentLorebook] fetch 拦截异常:', err);
    }
    return original.apply(this, arguments as any);
  };
  host.fetch = wrapper;
  fetchPatch = { original, wrapper };
}

function tryInterceptWorldEdit(input: any, init?: any): Promise<Response> | null {
  if (disposed || !ui.cardLoreTakeover) return null;
  // 本插件自己的落盘流程直接放行，并清掉残留待命状态
  if (cardLoreUpdateState.applying) {
    armed = null;
    return null;
  }
  if (internalSaveDepth > 0) return null;

  const url = extractRequestUrl(input);
  if (!url || !EDIT_URL_RE.test(url)) return null;

  const method = extractRequestMethod(input, init);
  if (method !== 'POST') return null;

  const body = typeof init?.body === 'string' ? init.body : null;
  if (!body) return null;

  let payload: any;
  try {
    payload = JSON.parse(body);
  } catch {
    return null;
  }
  const name: string = payload?.name;
  const data = payload?.data;
  if (!name || !data || typeof data !== 'object' || !data.entries || typeof data.entries !== 'object') {
    return null;
  }

  const now = Date.now();
  // 冲突流程结束后，拦下酒馆助手的二次静默覆盖（只还原缓存，不再弹窗）
  if (suppressThSave && now < suppressThSave.until && suppressThSave.names.has(name)) {
    return (async () => {
      try {
        await fetchWorldBookData(name, true);
      } catch {
        /* ignore */
      }
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    })();
  }
  const armedMatch = Boolean(armed && armed.ready && now < armed.expiresAt && armed.expectedNames.includes(name));
  const modalOpenMatch = Boolean(cardLoreUpdateState.visible && cardLoreUpdateState.bookName === name);
  if (!armedMatch && !modalOpenMatch) return null;

  const ctx = getContext();
  const worldNames: string[] = ctx?.getWorldInfoNames?.() ?? [];
  // 目标书不存在（首次导入新书）→ 不接管，交给原生/酒馆助手
  if (!worldNames.includes(name)) return null;

  const chid = armedMatch ? armed?.chid ?? null : cardLoreUpdateState.chid;
  const characters = ctx?.characters as any[] | undefined;
  const characterName = chid !== null && chid !== undefined ? characters?.[chid]?.name || '' : '';
  if (armedMatch) armed = null;

  return (async () => {
    try {
      // 强制从服务端取回旧数据；同时把被 saveWorldInfo 提前写脏的 worldInfoCache 还原
      const existing = await fetchWorldBookData(name, true);
      if (!(cardLoreUpdateState.visible && cardLoreUpdateState.bookName === name)) {
        if (existing) {
          void openCardLoreUpdate({
            source: 'tavern-helper',
            chid,
            characterName,
            bookName: name,
            incoming: data,
            existingData: existing,
          });
        } else {
          toast(`读取《${name}》旧数据失败，已跳过本次覆盖`, 'error');
        }
      }
    } catch (err) {
      console.warn('[FluentLorebook] 拦截酒馆助手世界书覆盖失败:', err);
    }
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  })();
}

/**
 * 拦截 TauriTavern 的冲突解析响应：原生按「使用新版」写盘后，立刻用合并结果覆盖写入，
 * 保证原生随后的 syncResolvedWorldInfo（重新 loadWorldInfo）读到的是合并后的数据。
 */
function tryInterceptTauriResolve(input: any, init?: any): Promise<Response> | null {
  if (disposed || !pendingTauriMerge) return null;
  const url = extractRequestUrl(input);
  if (!url || !RESOLVE_CONFLICT_URL_RE.test(url)) return null;
  if (extractRequestMethod(input, init) !== 'POST') return null;

  const pending = pendingTauriMerge;
  pendingTauriMerge = null;
  const original = fetchPatch?.original ?? host.fetch;

  return (async () => {
    const res: Response = await original.call(host, input, init);
    if (res && res.ok) {
      try {
        internalSaveDepth++;
        await saveWorldBookData(pending.bookName, pending.merged, { skipSort: true });
      } catch (err) {
        console.warn('[FluentLorebook] 写入合并后的世界书失败:', err);
      } finally {
        internalSaveDepth--;
      }
    }
    return res;
  })();
}
