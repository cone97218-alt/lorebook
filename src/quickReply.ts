import { openApp } from '@/state/ui';
import { doc } from '@/st/host';

const BTN_ID = 'fluent-lorebook-qr-btn';
let pollTimer: ReturnType<typeof setInterval> | null = null;
let observer: MutationObserver | null = null;

function ensureButtonHolder(sendForm: HTMLElement): HTMLElement {
  let bar = Array.from(sendForm.querySelectorAll('div')).find(d => d.id === 'qr--bar') as HTMLElement | undefined;
  if (!bar) {
    bar = doc.createElement('div');
    bar.id = 'qr--bar';
    bar.className = 'flex-container flexGap5';
    sendForm.prepend(bar);
  }
  let holder = bar.querySelector('.qr--buttons') as HTMLElement | null;
  if (!holder) {
    holder = doc.createElement('div');
    holder.className = 'qr--buttons';
    bar.appendChild(holder);
  }
  return holder;
}

function buildButton(title = '打开扩展'): HTMLElement {
  const btn = doc.createElement('div');
  btn.id = BTN_ID;
  btn.className = 'qr--button menu_button interactable';
  btn.setAttribute('tabindex', '0');
  btn.title = title;

  const icon = doc.createElement('i');
  icon.className = 'qr--button-icon fa-solid fa-puzzle-piece';
  btn.appendChild(icon);

  btn.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    openApp();
  });
  return btn;
}

function tryInject(title?: string): boolean {
  const sendForm = doc.getElementById('send_form');
  if (!sendForm) return false;
  if (doc.getElementById(BTN_ID)) return true;

  const holder = ensureButtonHolder(sendForm);
  holder.appendChild(buildButton(title));
  return true;
}

function removeButton(): void {
  doc.getElementById(BTN_ID)?.remove();
}

function startObserver(title?: string): void {
  if (observer) return;
  const sendForm = doc.getElementById('send_form');
  if (!sendForm) return;
  observer = new MutationObserver(() => {
    if (!doc.getElementById(BTN_ID)) tryInject(title);
  });
  observer.observe(sendForm, { childList: true, subtree: true });
}

function stopObserver(): void {
  observer?.disconnect();
  observer = null;
}

export function syncQuickReplyButton(enabled: boolean, title = '打开扩展'): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (!enabled) {
    stopObserver();
    removeButton();
    return;
  }
  if (tryInject(title)) {
    startObserver(title);
    return;
  }

  let attempts = 0;
  pollTimer = setInterval(() => {
    if (tryInject(title) || ++attempts > 40) {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
      if (doc.getElementById(BTN_ID)) startObserver(title);
    }
  }, 500);
}

export function disposeQuickReplyButton(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  stopObserver();
  removeButton();
}
