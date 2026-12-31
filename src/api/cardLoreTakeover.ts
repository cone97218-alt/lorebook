import { getContext } from '@/st/context';
import { host, hostDynamicImport, getHostJQuery } from '@/st/host';
import { fetchWorldBookData } from '@/api/lorebook';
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
 * 覆盖两条原生覆盖路径：
 * 1. 酒馆原生弹窗（checkEmbeddedWorld / importEmbeddedWorldInfo）
 *    → 包装 Popup.prototype.show，命中「内嵌世界书导入/覆盖确认」且目标同名书已存在时，
 *      不展示原生弹窗并返回取消，让原生流程直接 return（不写盘），改由本插件弹出对比弹窗。
 * 2. 酒馆助手优化项「使用[替换/更新角色卡]功能时更新世界书」
 *    → 捕获 #character_replace_file 点击 + CHAT_CHANGED 武装，
 *      拦下随后发往 /api/worldinfo/edit 的静默覆盖请求：不发请求、还原被提前写脏的缓存、
 *      返回伪 200 让酒馆助手后续流程照常完成，改由本插件弹出对比弹窗。
 */

const CONFIRM_TYPE_FALLBACK = 2;
const EDIT_URL_RE = /\/api\/worldinfo\/edit(?:\?|$)/;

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

let disposed = false;
let initToken = 0;
let popupPatch: { proto: any; original: (...args: any[]) => any } | null = null;
let fetchPatch: { original: any; wrapper: any } | null = null;
let clickAbort: AbortController | null = null;
let eventOff: (() => void) | null = null;
let armed: ArmedState | null = null;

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

  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : typeof input?.url === 'string'
          ? input.url
          : '';
  if (!url || !EDIT_URL_RE.test(url)) return null;

  const method = String(init?.method || (input && typeof input === 'object' ? input.method : '') || 'GET').toUpperCase();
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
