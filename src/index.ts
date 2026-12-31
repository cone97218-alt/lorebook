import { createApp, watch, type App as VueApp, type WatchStopHandle } from 'vue';
import App from '@/App.vue';
import { hydrateSettings } from '@/api/settings';
import { getContext } from '@/st/context';
import {
  host,
  doc,
  createHostAbortController,
  runPreviousRuntimeCleanup,
  setCurrentRuntime,
} from '@/st/host';
import { guardEditableArrowKeys } from '@/st/keyboard';
import {
  injectMenuButton,
  injectWorldDrawerButton,
  syncWorldDrawerButton,
  disposeMenuButtons,
} from '@/menu';
import {
  syncTopBarButton,
  initNativeWorldBookInterceptor,
  disposeTopBar,
} from '@/topbar';
import { syncQuickReplyButton, disposeQuickReplyButton } from '@/quickReply';
import { ui, openApp } from '@/state/ui';
import {
  lorebookState,
  selectWorldBook,
  refreshBoundBooks,
  disposeLorebookListeners,
} from '@/state/lorebook';
import { lastInternalSaveTime } from '@/api/lorebook';
import { initCardLoreTakeover, disposeCardLoreTakeover } from '@/api/cardLoreTakeover';
import { recordHostActivation } from '@/api/activation';
import { PLUGIN_VERSION, BUILD_HASH, IS_HELPER_MODE, versionedAssetUrl } from '@/version';

// 样式打包
import '@/styles/base.css';
import '@/styles/theme.css';

const HOST_ID = 'fluent-lorebook-host';

/**
 * 钉死可继承排版属性，彻底切断宿主全局样式通过继承穿透进 Shadow DOM
 */
const INHERITED_RESET: Record<string, string> = {
  'font-family': 'inherit',
  'font-size': '14px',
  'font-weight': '400',
  'font-style': 'normal',
  'line-height': '1.6',
  'letter-spacing': 'normal',
  'text-align': 'left',
  'text-transform': 'none',
  'text-indent': '0',
  'white-space': 'normal',
  'color': '#1c242c',
  'direction': 'ltr',
};

let mountedApp: VueApp<Element> | null = null;
let hostSyncTimer: ReturnType<typeof setTimeout> | null = null;
let bindReadyTimer: ReturnType<typeof setTimeout> | null = null;
let runtimeAbort: AbortController | null = null;
const watchStops: WatchStopHandle[] = [];
const boundEventHandlers: Array<{ es: any; event: string; handler: (...args: any[]) => void }> = [];

function mount(): void {
  let hostEl = doc.getElementById(HOST_ID);
  if (!hostEl) {
    hostEl = doc.createElement('div');
    hostEl.id = HOST_ID;
    doc.body.appendChild(hostEl);
  }

  hostEl.style.setProperty('display', 'contents', 'important');
  for (const [prop, value] of Object.entries(INHERITED_RESET)) {
    hostEl.style.setProperty(prop, value, 'important');
  }

  const shadow = hostEl.shadowRoot ?? hostEl.attachShadow({ mode: 'open' });
  shadow.textContent = '';

  // 注入方向键冒泡拦截，保护表单输入不触发 ST 的 Swipe 翻页
  guardEditableArrowKeys(shadow);

  // 注入 FontAwesome 样式表进入 Shadow Root，确保图标正常显示
  const hostLinks = doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]');
  let injectedFa = false;
  hostLinks.forEach(l => {
    const href = l.getAttribute('href') || l.href;
    if (href && (href.includes('fontawesome') || href.includes('solid') || href.includes('brands'))) {
      const clone = doc.createElement('link');
      clone.rel = 'stylesheet';
      clone.href = l.href;
      shadow.appendChild(clone);
      injectedFa = true;
    }
  });

  if (!injectedFa) {
    for (const path of ['/css/fontawesome.min.css', '/css/solid.min.css', '/css/brands.min.css']) {
      const fallback = doc.createElement('link');
      fallback.rel = 'stylesheet';
      fallback.href = path;
      shadow.appendChild(fallback);
    }
  }

  // 样式注入：酒馆助手单文件模式内联 <style>，原生扩展模式使用带版本号的 <link>
  if (IS_HELPER_MODE) {
    const inlineCss = (host as Record<string, any>).__FLUENT_LOREBOOK_INLINE_CSS__ || '';
    if (inlineCss) {
      const styleEl = doc.createElement('style');
      styleEl.id = 'fluent-lorebook-inline-css';
      styleEl.textContent = inlineCss;
      shadow.appendChild(styleEl);
    }
  } else {
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = versionedAssetUrl('./index.css', import.meta.url);
    shadow.appendChild(link);
  }

  const container = doc.createElement('div');
  shadow.appendChild(container);

  mountedApp = createApp(App);
  mountedApp.mount(container);

  if (runtimeAbort) {
    host.addEventListener(
      'pagehide',
      () => {
        mountedApp?.unmount();
        mountedApp = null;
      },
      { signal: runtimeAbort.signal },
    );
  }
}

function syncFromHost(bookName?: string): void {
  if (hostSyncTimer) clearTimeout(hostSyncTimer);
  hostSyncTimer = setTimeout(() => {
    // 1. 若面板未打开，不进行任何重载处理，省电且不占用网络
    if (!ui.open) return;
    // 2. 若正在保存、有未落盘修改、或用户正处于条目编辑详情页中：绝不重新拉取，确保用户输入绝对安全
    if (lorebookState.isSaving || lorebookState.isDirty || lorebookState.viewMode === 'editor') {
      return;
    }
    // 3. 若为自身刚刚发起的保存操作，忽略事件回声
    if (Date.now() - lastInternalSaveTime < 2500) {
      return;
    }
    // 4. 刷新绑定世界书列表
    refreshBoundBooks();
    // 5. 仅当外部确实修改了当前正在列表页查看的书时，才静默重载当前书
    if (bookName && bookName === lorebookState.currentBook) {
      void selectWorldBook(bookName, true, true);
    }
  }, 150);
}

function addHostEvent(es: any, event: string, handler: (...args: any[]) => void): void {
  if (!es || !event) return;
  es.on(event, handler);
  boundEventHandlers.push({ es, event, handler });
}

/**
 * 宿主事件与生命周期管理
 */
function bindLifecycleEvents(): void {
  const ctx = getContext();
  if (!ctx?.eventSource || !ctx?.eventTypes) return;

  const { eventSource: es, eventTypes: et } = ctx;

  addHostEvent(es, et.CHAT_CHANGED, () => {
    refreshBoundBooks();
    if (ui.open && lorebookState.viewMode === 'list' && !lorebookState.isDirty) {
      if (lorebookState.bookScope === 'character' && lorebookState.boundBooks.character.length > 0) {
        if (!lorebookState.boundBooks.character.includes(lorebookState.currentBook)) {
          const remembered = lorebookState.scopeBooks.character;
          const target =
            remembered && lorebookState.boundBooks.character.includes(remembered)
              ? remembered
              : lorebookState.boundBooks.character[0];
          void selectWorldBook(target);
        }
      } else if (lorebookState.bookScope === 'chat' && lorebookState.boundBooks.chat.length > 0) {
        if (!lorebookState.boundBooks.chat.includes(lorebookState.currentBook)) {
          const remembered = lorebookState.scopeBooks.chat;
          const target =
            remembered && lorebookState.boundBooks.chat.includes(remembered)
              ? remembered
              : lorebookState.boundBooks.chat[0];
          void selectWorldBook(target);
        }
      }
    }
  });

  addHostEvent(es, et.WORLDINFO_UPDATED, (bookName: string) => {
    syncFromHost(bookName);
  });

  const wiActivatedEvent = (et as Record<string, string>).WORLD_INFO_ACTIVATED || 'world_info_activated';
  addHostEvent(es, wiActivatedEvent, (entries: unknown) => {
    const batch = recordHostActivation(entries);
    lorebookState.lastActivationBatch = batch;
  });

  if (et.WORLDINFO_SETTINGS_UPDATED) {
    addHostEvent(es, et.WORLDINFO_SETTINGS_UPDATED, () => {
      refreshBoundBooks();
    });
  }

  if (et.CHARACTER_EDITED) {
    addHostEvent(es, et.CHARACTER_EDITED, () => {
      refreshBoundBooks();
    });
  }
}

function bindWhenReady(attempt = 0): void {
  if (runtimeAbort?.signal.aborted) return;
  if (host.SillyTavern?.getContext) {
    try {
      hydrateSettings();
      bindLifecycleEvents();
      // 接管角色卡更新世界书：原生弹窗 + 酒馆助手静默覆盖
      void initCardLoreTakeover();
    } catch (e) {
      console.error('[FluentLorebook] 初始化异常', e);
    }
    return;
  }
  if (attempt > 40) return;
  bindReadyTimer = setTimeout(() => bindWhenReady(attempt + 1), 500);
}

function cleanup(): void {
  if (hostSyncTimer) {
    clearTimeout(hostSyncTimer);
    hostSyncTimer = null;
  }
  if (bindReadyTimer) {
    clearTimeout(bindReadyTimer);
    bindReadyTimer = null;
  }
  while (watchStops.length > 0) {
    try {
      watchStops.pop()?.();
    } catch {
      /* ignore */
    }
  }
  while (boundEventHandlers.length > 0) {
    const item = boundEventHandlers.pop();
    try {
      item?.es?.off?.(item.event, item.handler);
      item?.es?.removeListener?.(item.event, item.handler);
    } catch {
      /* ignore */
    }
  }
  runtimeAbort?.abort();
  runtimeAbort = null;

  disposeCardLoreTakeover();
  disposeLorebookListeners();
  disposeTopBar();
  disposeMenuButtons();
  disposeQuickReplyButton();

  if (mountedApp) {
    try {
      mountedApp.unmount();
    } catch {
      /* ignore */
    }
    mountedApp = null;
  }

  doc.getElementById(HOST_ID)?.remove();
}

function bootstrap(): void {
  // 热重载幂等清理：先卸载旧实例再挂载新实例
  const { wasOpen } = runPreviousRuntimeCleanup();
  runtimeAbort = createHostAbortController();

  setCurrentRuntime({
    version: PLUGIN_VERSION,
    buildHash: BUILD_HASH,
    get wasOpen() {
      return ui.open;
    },
    cleanup,
  });

  mount();
  injectMenuButton('流畅世界书');
  injectWorldDrawerButton();
  syncWorldDrawerButton(ui.showWorldDrawerBtn);
  watchStops.push(watch(() => ui.showWorldDrawerBtn, on => syncWorldDrawerButton(on)));

  syncTopBarButton(ui.showTopBar, '流畅世界书');
  watchStops.push(watch(() => ui.showTopBar, on => syncTopBarButton(on, '流畅世界书')));

  initNativeWorldBookInterceptor(() => ui.replaceNativeWorldBook);

  syncQuickReplyButton(ui.showQuickReply, '流畅世界书');
  watchStops.push(watch(() => ui.showQuickReply, on => syncQuickReplyButton(on, '流畅世界书')));

  bindWhenReady();

  // 热更新前若面板处于打开状态，重载后自动无感恢复
  if (wasOpen) {
    openApp();
  }
}

if (doc.readyState === 'loading') {
  doc.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
