import { openApp } from '@/state/ui';
import { doc, getHostJQuery } from '@/st/host';

const MENU_ITEM_ID = 'fluent-lorebook-menu-item';
const MENU_WRAPPER_ID = 'fluent-lorebook-menu-wrapper';
const DRAWER_BTN_ID = 'open-fluent-lorebook-drawer-btn';

let menuPollTimer: ReturnType<typeof setInterval> | null = null;
let drawerPollTimer: ReturnType<typeof setInterval> | null = null;

/**
 * 在 ST 魔杖扩展菜单 (#extensionsMenu) 中注入扩展入口。
 */
export function injectMenuButton(title = '流畅世界书'): void {
  if (menuPollTimer) {
    clearInterval(menuPollTimer);
    menuPollTimer = null;
  }

  const tryInject = () => {
    const menu = doc.getElementById('extensionsMenu');
    if (!menu) return false;
    if (doc.getElementById(MENU_ITEM_ID)) return true;

    const wrapper = doc.createElement('div');
    wrapper.id = MENU_WRAPPER_ID;
    wrapper.className = 'extension_container interactable';
    wrapper.tabIndex = 0;
    wrapper.innerHTML = `
      <a id="${MENU_ITEM_ID}" class="list-group-item" href="#" title="${title}">
        <i class="fa-solid fa-book-bookmark"></i>
        <span>${title}</span>
      </a>
    `;

    wrapper.addEventListener('click', e => {
      e.preventDefault();
      openApp('lorebook');
      const jq = getHostJQuery();
      if (jq) jq('#extensionsMenu').hide();
      else menu.style.display = 'none';
    });

    menu.appendChild(wrapper);
    return true;
  };

  if (tryInject()) return;
  let attempts = 0;
  menuPollTimer = setInterval(() => {
    if (tryInject() || ++attempts > 40) {
      if (menuPollTimer) clearInterval(menuPollTimer);
      menuPollTimer = null;
    }
  }, 500);
}

/**
 * 在 ST 原生世界书抽屉 (#world_popup) 内注入「打开流畅编辑器」快捷按钮
 */
export function injectWorldDrawerButton(): void {
  if (drawerPollTimer) {
    clearInterval(drawerPollTimer);
    drawerPollTimer = null;
  }

  const tryInject = () => {
    const container = doc.querySelector('#world_popup .flex-container');
    if (!container) return false;
    if (doc.getElementById(DRAWER_BTN_ID)) return true;

    const btn = doc.createElement('div');
    btn.id = DRAWER_BTN_ID;
    btn.className = 'menu_button menu_button_icon';
    btn.style.cssText =
      'background: rgba(34, 139, 230, 0.2); border: 1px solid var(--SmartThemeHighlightColor, #228be6); color: var(--SmartThemeHighlightColor, #228be6);';
    btn.title = 'Fluent Lorebook';
    btn.innerHTML = '<i class="fa-solid fa-feather-pointed"></i>';

    btn.addEventListener('click', e => {
      e.preventDefault();
      openApp('lorebook');
    });

    container.prepend(btn);
    return true;
  };

  if (tryInject()) return;
  let attempts = 0;
  drawerPollTimer = setInterval(() => {
    if (tryInject() || ++attempts > 60) {
      if (drawerPollTimer) clearInterval(drawerPollTimer);
      drawerPollTimer = null;
    }
  }, 500);
}

export function syncWorldDrawerButton(show: boolean): void {
  const el = doc.getElementById(DRAWER_BTN_ID);
  if (el) el.style.display = show ? '' : 'none';
}

export function disposeMenuButtons(): void {
  if (menuPollTimer) {
    clearInterval(menuPollTimer);
    menuPollTimer = null;
  }
  if (drawerPollTimer) {
    clearInterval(drawerPollTimer);
    drawerPollTimer = null;
  }
  doc.getElementById(MENU_WRAPPER_ID)?.remove();
  doc.getElementById(MENU_ITEM_ID)?.closest('.extension_container')?.remove();
  doc.getElementById(DRAWER_BTN_ID)?.remove();
}
