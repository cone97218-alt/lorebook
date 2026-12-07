import { openApp } from '@/state/ui';
import { selectWorldBook } from '@/state/lorebook';
import { getContext } from '@/st/context';
import { host, doc, createHostAbortController, getHostJQuery } from '@/st/host';
import { getHostWorldInfo } from '@/api/lorebook';

const BTN_ID = 'fluent-lorebook-topbar-btn';
let pollTimer: ReturnType<typeof setInterval> | null = null;
let interceptorAbort: AbortController | null = null;
let hookedHostWI: any = null;
let originalOpenWorldInfoEditor: ((...args: any[]) => any) | null = null;

function buildButton(title = '新扩展'): HTMLElement {
  const btn = doc.createElement('div');
  btn.id = BTN_ID;
  btn.className = 'drawer';
  btn.innerHTML = `
    <div class="drawer-toggle">
      <div class="drawer-icon fa-solid fa-puzzle-piece fa-fw closedIcon" title="${title}"></div>
    </div>
  `;
  btn.querySelector('.drawer-toggle')?.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    openApp();
  });
  return btn;
}

function tryInject(title?: string): boolean {
  const holder = doc.getElementById('top-settings-holder');
  if (!holder) return false;
  if (doc.getElementById(BTN_ID)) return true;

  const btn = buildButton(title);
  const persona = doc.getElementById('persona-management-button');
  if (persona) persona.before(btn);
  else holder.appendChild(btn);
  return true;
}

function removeButton(): void {
  doc.getElementById(BTN_ID)?.remove();
}

/**
 * 根据开关同步注入/移除顶栏按钮
 */
export function syncTopBarButton(enabled: boolean, title = '新扩展'): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (!enabled) {
    removeButton();
    return;
  }
  if (tryInject(title)) return;

  let attempts = 0;
  pollTimer = setInterval(() => {
    if (tryInject(title) || ++attempts > 40) {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
    }
  }, 500);
}

/**
 * 拦截酒馆原生世界书按钮，点击时直接唤起本插件面板并定位至目标世界书
 */
export function initNativeWorldBookInterceptor(getEnabled: () => boolean): void {
  if (interceptorAbort) return;
  interceptorAbort = createHostAbortController();

  // 1. 全局拦截原生世界书相关点击事件
  doc.addEventListener(
    'click',
    (e: MouseEvent) => {
      if (!getEnabled()) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;

      // 命中原生顶部世界书按钮图标或其切换器
      const isNativeTopBtn = target.closest('#WI-SP-button .drawer-toggle, #WIDrawerIcon');
      if (isNativeTopBtn) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        openApp('lorebook');
        return;
      }

      // 命中角色卡世界书按钮 (#world_button)
      const isCharWorldBtn = target.closest('#world_button');
      if (isCharWorldBtn && !e.shiftKey && !e.altKey) {
        const ctx = getContext();
        const jq = getHostJQuery();
        const chid = jq?.('#set_character_world')?.data?.('chid') ?? ctx?.characterId;
        const characters = ctx?.characters || host.characters;
        const char = chid !== undefined && characters ? characters[chid as any] : null;
        const worldName = (char as any)?.data?.extensions?.world || (char as any)?.world;
        if (worldName && typeof worldName === 'string') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          void selectWorldBook(worldName).catch(err => host.toastr?.error?.(`加载世界书失败: ${err?.message || err}`));
          openApp('lorebook');
          return;
        }
      }

      // 命中当前会话世界书按钮 (.chat_lorebook_button)
      const isChatWorldBtn = target.closest('.chat_lorebook_button');
      if (isChatWorldBtn && !e.shiftKey && !e.altKey) {
        const ctx = getContext();
        const chatWi = ctx?.chatMetadata?.world_info;
        const worldName = typeof chatWi === 'string' ? chatWi : (Array.isArray(chatWi) ? chatWi[0] : null);
        if (worldName) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          void selectWorldBook(worldName).catch(err => host.toastr?.error?.(`加载世界书失败: ${err?.message || err}`));
          openApp('lorebook');
          return;
        }
      }
    },
    { capture: true, signal: interceptorAbort.signal },
  );

  // 2. 挂钩 hostWI.openWorldInfoEditor，捕获由酒馆内核直接触发的打开世界书行为
  void getHostWorldInfo().then(hostWI => {
    if (!interceptorAbort || interceptorAbort.signal.aborted) return;
    if (hostWI && typeof hostWI.openWorldInfoEditor === 'function') {
      hookedHostWI = hostWI;
      originalOpenWorldInfoEditor = hostWI.openWorldInfoEditor;
      hostWI.openWorldInfoEditor = function (worldName: string) {
        if (getEnabled()) {
          if (worldName) {
            void selectWorldBook(worldName).catch(err => host.toastr?.error?.(`加载世界书失败: ${err?.message || err}`));
          }
          openApp('lorebook');
          return;
        }
        return originalOpenWorldInfoEditor?.apply(this, arguments as unknown as any[]);
      };
    }
  }).catch(() => {});
}

export function disposeTopBar(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  removeButton();
  interceptorAbort?.abort();
  interceptorAbort = null;
  if (hookedHostWI && originalOpenWorldInfoEditor) {
    try {
      hookedHostWI.openWorldInfoEditor = originalOpenWorldInfoEditor;
    } catch {
      /* ignore */
    }
  }
  hookedHostWI = null;
  originalOpenWorldInfoEditor = null;
}

