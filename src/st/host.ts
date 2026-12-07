/**
 * 宿主环境桥接层：同时兼容 SillyTavern 原生扩展模式与酒馆助手 (Tavern Helper) iframe 沙箱模式。
 * 所有跨 iframe 敏感能力（DOM、fetch、localStorage、AbortController、ESM 动态导入、热重载清理钩子）
 * 统一收敛于此，避免手机端 WebView 跨 iframe AbortSignal / rAF / localStorage 异常。
 */

export const host = (
  typeof window !== 'undefined' && window.parent && window.parent !== window
    ? window.parent
    : typeof window !== 'undefined'
      ? window
      : ({} as Window)
) as Window & Record<PropertyKey, any>;

export const doc: Document = host.document;

export const hostStorage: Storage = host.localStorage;

export function hostFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return host.fetch(input, init);
}

export function createHostAbortController(): AbortController {
  const Ctor = host.AbortController || AbortController;
  return new Ctor();
}

export function hostDynamicImport<T = any>(path: string): Promise<T> {
  const importer = host.Function('p', 'return import(new URL(p, location.href).href)');
  return importer(path);
}

export function getHostJQuery(): any {
  return host.$ || host.jQuery || (typeof $ !== 'undefined' ? $ : null);
}

export interface FluentLorebookRuntime {
  cleanup: () => void;
  version: string;
  buildHash: string;
  wasOpen?: boolean;
}

export interface FluentLorebookLoaderBridge {
  reloadNow: (silent?: boolean) => Promise<boolean>;
  checkForUpdates: () => Promise<{ hasUpdate: boolean; remoteHash?: string; localHash?: string }>;
  buildHash?: string;
  version?: string;
}

export const RUNTIME_KEY = Symbol.for('fluent-lorebook-runtime');
export const LOADER_KEY = Symbol.for('fluent-lorebook-loader');

export function runPreviousRuntimeCleanup(): { wasOpen: boolean } {
  const prev = host[RUNTIME_KEY] as FluentLorebookRuntime | undefined;
  const wasOpen = Boolean(prev?.wasOpen);
  if (prev && typeof prev.cleanup === 'function') {
    try {
      prev.cleanup();
    } catch (err) {
      console.warn('[FluentLorebook] Previous runtime cleanup error:', err);
    }
  }
  return { wasOpen };
}

export function setCurrentRuntime(runtime: FluentLorebookRuntime): void {
  host[RUNTIME_KEY] = runtime;
}

export function getHelperLoader(): FluentLorebookLoaderBridge | null {
  const loader = host[LOADER_KEY] as FluentLorebookLoaderBridge | undefined;
  return loader && typeof loader.reloadNow === 'function' ? loader : null;
}
