/**
 * 流畅世界书 (Fluent Lorebook) — 酒馆助手 (Tavern Helper) 远程热更新引导脚本
 *
 * 安装方式：
 * 1. 打开酒馆助手 (JS-Slash-Runner) -> 脚本库 -> 新建全局脚本
 * 2. 将本文件全部内容粘贴进去并启用即可（无需安装原扩展）
 * 3. 后续更新无需重新复制脚本：每次启动会自动后台静默检测更新，点击面板「刷新」也可立即热更新
 */
(function () {
  'use strict';

  var REPO = 'cone97218-alt/lorebook';
  var BRANCH = 'main';
  var BUNDLE_PATH = 'dist/fluent-lorebook.bundle.js';
  var VERSION_PATH = 'dist/version.json';

  var IDB_NAME = 'fluent_lorebook_hotreload_v1';
  var IDB_STORE = 'cache';
  var CACHE_KEY = 'bundle_v1';
  var RUNTIME_KEY = Symbol.for('fluent-lorebook-runtime');
  var LOADER_KEY = Symbol.for('fluent-lorebook-loader');

  var host = window.parent && window.parent !== window ? window.parent : window;
  var reloadInFlight = null;

  function toast(type, msg) {
    try {
      var t = host.toastr;
      if (t && typeof t[type] === 'function') {
        t[type](msg, '流畅世界书');
        return;
      }
    } catch (_) {}
    console.log('[FluentLorebook Loader]', type, msg);
  }

  // 兼容旧版 WebView 的竞速函数（不依赖 Promise.any）
  function firstFulfilled(promises) {
    return new Promise(function (resolve, reject) {
      var pending = promises.length;
      if (!pending) return reject(new Error('No URLs to fetch'));
      var errors = [];
      promises.forEach(function (p, idx) {
        Promise.resolve(p).then(resolve, function (err) {
          errors[idx] = err;
          if (--pending === 0) {
            reject(new Error('All mirrors failed: ' + errors.map(function (e) { return e && e.message; }).join('; ')));
          }
        });
      });
    });
  }

  // 无跨 iframe AbortSignal 的安全超时 fetch（规避手机端 WebView TypeError）
  function fetchTextWithTimeout(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        reject(new Error('Timeout (' + timeoutMs + 'ms): ' + url));
      }, timeoutMs);

      host.fetch(url, { cache: 'no-store' }).then(
        function (res) {
          if (settled) return;
          if (!res.ok) {
            settled = true;
            clearTimeout(timer);
            reject(new Error('HTTP ' + res.status + ': ' + url));
            return;
          }
          res.text().then(
            function (text) {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              resolve(text);
            },
            function (err) {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              reject(err);
            }
          );
        },
        function (err) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  // IndexedDB 缓存封装（彻底避免手机端 localStorage 5MB 配额爆仓）
  function openCacheDB() {
    return new Promise(function (resolve, reject) {
      try {
        var req = host.indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error || new Error('IDB open failed')); };
      } catch (err) {
        reject(err);
      }
    });
  }

  function readCache() {
    return openCacheDB().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(IDB_STORE, 'readonly');
          var req = tx.objectStore(IDB_STORE).get(CACHE_KEY);
          req.onsuccess = function () { resolve(req.result || null); };
          req.onerror = function () { resolve(null); };
        } catch (_) {
          resolve(null);
        }
      });
    }).catch(function () {
      return null;
    });
  }

  function writeCache(record) {
    return openCacheDB().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put(record, CACHE_KEY);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
        } catch (_) {
          resolve(false);
        }
      });
    }).catch(function () {
      return false;
    });
  }

  // 1. 解析最新 commit SHA，避免 jsDelivr@main 边缘旧缓存
  function resolveLatestSha() {
    var apiUrl = 'https://api.github.com/repos/' + REPO + '/commits/' + BRANCH;
    return fetchTextWithTimeout(apiUrl, 4000)
      .then(function (text) {
        var data = JSON.parse(text);
        return data && typeof data.sha === 'string' && data.sha.length >= 7 ? data.sha : null;
      })
      .catch(function () {
        return null;
      });
  }

  function buildMirrorUrls(ref, filePath) {
    var q = ref === BRANCH ? '?t=' + Date.now() : '';
    return [
      'https://fastly.jsdelivr.net/gh/' + REPO + '@' + ref + '/' + filePath + q,
      'https://gcore.jsdelivr.net/gh/' + REPO + '@' + ref + '/' + filePath + q,
      'https://testingcf.jsdelivr.net/gh/' + REPO + '@' + ref + '/' + filePath + q,
      'https://cdn.jsdelivr.net/gh/' + REPO + '@' + ref + '/' + filePath + q,
      'https://raw.githubusercontent.com/' + REPO + '/' + ref + '/' + filePath + q,
    ];
  }

  function fetchRemoteFile(filePath, sha) {
    if (sha) {
      var urls = buildMirrorUrls(sha, filePath);
      return firstFulfilled(urls.map(function (u) { return fetchTextWithTimeout(u, 8000); }));
    }
    var rawUrl = 'https://raw.githubusercontent.com/' + REPO + '/' + BRANCH + '/' + filePath + '?t=' + Date.now();
    return fetchTextWithTimeout(rawUrl, 5000).catch(function () {
      // 后台静默 purge 并竞速 4 个 jsDelivr 节点
      try {
        host.fetch('https://purge.jsdelivr.net/gh/' + REPO + '@' + BRANCH + '/' + filePath).catch(function () {});
      } catch (_) {}
      var mirrors = buildMirrorUrls(BRANCH, filePath).slice(0, 4);
      return firstFulfilled(mirrors.map(function (u) { return fetchTextWithTimeout(u, 8000); }));
    });
  }

  function fetchRemoteVersion(sha) {
    return fetchRemoteFile(VERSION_PATH, sha).then(function (text) {
      return JSON.parse(text);
    });
  }

  function runBundle(code) {
    if (!code || code.length < 500 || code.indexOf('Fluent Lorebook') === -1) {
      throw new Error('下载的脚本内容无效或不完整');
    }
    // 在宿主窗口作用域执行，确保 Vue 3 DOM / AbortController / rAF / localStorage 原生可用
    host.Function(code)();
  }

  function getCurrentHash() {
    var rt = host[RUNTIME_KEY];
    return (rt && rt.buildHash) || '';
  }

  function checkForUpdates() {
    return resolveLatestSha()
      .then(function (sha) {
        return fetchRemoteVersion(sha).then(function (ver) {
          var localHash = getCurrentHash();
          var remoteHash = (ver && ver.buildHash) || '';
          return {
            hasUpdate: Boolean(remoteHash && localHash && remoteHash !== localHash),
            remoteHash: remoteHash,
            localHash: localHash,
            version: ver && ver.version,
            sha: sha,
          };
        });
      })
      .catch(function () {
        return { hasUpdate: false };
      });
  }

  function reloadNow(silent) {
    if (reloadInFlight) return reloadInFlight;
    reloadInFlight = resolveLatestSha()
      .then(function (sha) {
        return Promise.all([
          fetchRemoteFile(BUNDLE_PATH, sha),
          fetchRemoteVersion(sha).catch(function () { return null; }),
        ]);
      })
      .then(function (pair) {
        var code = pair[0];
        var ver = pair[1];
        var prevHash = getCurrentHash();
        var nextHash = (ver && ver.buildHash) || '';

        // 先执行新版再异步写缓存，缓存失败绝不阻断运行
        runBundle(code);
        void writeCache({
          code: code,
          buildHash: nextHash || getCurrentHash(),
          version: (ver && ver.version) || '',
          updatedAt: Date.now(),
        });

        var actualHash = getCurrentHash();
        if (!silent) {
          if (prevHash && actualHash && prevHash !== actualHash) {
            toast('success', '已更新至最新版 (' + actualHash + ')');
          } else {
            toast('info', '已是最新版本 (' + (actualHash || 'ok') + ')');
          }
        }
        return true;
      })
      .catch(function (err) {
        if (!silent) {
          toast('error', '热更新失败：' + (err && err.message ? err.message : String(err)));
        }
        return false;
      })
      .finally(function () {
        reloadInFlight = null;
      });
    return reloadInFlight;
  }

  // 暴露给主界面刷新按钮调用
  host[LOADER_KEY] = {
    reloadNow: reloadNow,
    checkForUpdates: checkForUpdates,
  };

  // 酒馆助手脚本被禁用/卸载时，自动清理宿主 DOM 与事件监听
  window.addEventListener('unload', function () {
    try {
      var rt = host[RUNTIME_KEY];
      if (rt && typeof rt.cleanup === 'function') {
        rt.cleanup();
      }
      if (host[LOADER_KEY] && host[LOADER_KEY].reloadNow === reloadNow) {
        delete host[LOADER_KEY];
      }
    } catch (_) {}
  });

  // 启动流程：优先命中本地 IndexedDB 缓存秒开，再后台静默检查远端热更新
  readCache().then(function (cached) {
    if (cached && cached.code) {
      try {
        runBundle(cached.code);
      } catch (err) {
        console.warn('[FluentLorebook Loader] Cached bundle failed, fetching fresh...', err);
        return reloadNow(false);
      }
      // 后台静默检查是否有新版本
      checkForUpdates().then(function (res) {
        if (res && res.hasUpdate) {
          void reloadNow(true).then(function (ok) {
            if (ok) {
              toast('success', '后台已热更新至新版 (' + res.remoteHash + ')');
            }
          });
        }
      });
      return;
    }

    // 首次冷启动无缓存：拉取远端并直接运行
    reloadNow(true).then(function (ok) {
      if (!ok) {
        toast('error', '首次加载失败，请检查网络或稍后重试');
      }
    });
  });
})();
