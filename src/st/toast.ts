import { reactive } from 'vue';

export type ToastType = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
  title?: string;
  action?: ToastAction;
  duration: number;
}

export interface ToastOptions {
  title?: string;
  action?: ToastAction;
  duration?: number;
}

/**
 * 插件内置轻量 Toast（渲染在 Shadow DOM 根层，跟随插件主题，样式统一柔和）。
 * 保留 toast(message, type, title?) 兼容签名。
 */
export const toastState = reactive({
  items: [] as ToastItem[],
});

let seq = 0;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

export function dismissToast(id: number): void {
  const idx = toastState.items.findIndex(t => t.id === id);
  if (idx !== -1) toastState.items.splice(idx, 1);
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
}

export function toast(
  message: string,
  type: ToastType = 'info',
  titleOrOptions?: string | ToastOptions,
): number {
  const options: ToastOptions =
    typeof titleOrOptions === 'string' ? { title: titleOrOptions } : (titleOrOptions ?? {});
  const id = ++seq;
  const duration = options.duration ?? (options.action ? 5200 : 2600);
  const item: ToastItem = {
    id,
    message: String(message ?? ''),
    type,
    title: options.title,
    action: options.action,
    duration,
  };
  toastState.items.push(item);
  while (toastState.items.length > 4) {
    const oldest = toastState.items[0];
    if (!oldest) break;
    dismissToast(oldest.id);
  }
  timers.set(
    id,
    setTimeout(() => dismissToast(id), duration),
  );
  return id;
}
