export const PLUGIN_VERSION = typeof __PLUGIN_VERSION__ === 'string' ? __PLUGIN_VERSION__ : '1.0.0';
export const BUILD_HASH = typeof __BUILD_HASH__ === 'string' ? __BUILD_HASH__ : 'dev';
export const IS_HELPER_MODE = typeof __HELPER_MODE__ === 'boolean' ? __HELPER_MODE__ : false;

/**
 * 将相对产物路径解析为带版本号的绝对 URL，避免浏览器缓存
 */
export function versionedAssetUrl(relativePath: string, baseModuleUrl: string): string {
  const url = new URL(relativePath, baseModuleUrl);
  url.searchParams.set('ver', PLUGIN_VERSION);
  return url.href;
}
