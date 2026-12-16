/**
 * service-worker.js —— 离线缓存
 *
 * 策略：
 * 1. 安装时预缓存应用外壳（HTML / CSS / JS / 图标 / manifest）
 * 2. 页面导航：网络优先，失败回退缓存中的 index.html（离线可打开）
 * 3. 同源静态资源：网络优先，失败回退缓存（发版后一次刷新即生效，离线仍可用）
 * 4. Google Fonts：运行时缓存（stale-while-revalidate），失败静默，交由本地字体回退
 *
 * 更新版本：修改 CACHE_VERSION 即可让新 SW 安装并清理旧缓存。
 */
'use strict';

var CACHE_VERSION = 'v4';
var CORE_CACHE = 'citywalk-core-' + CACHE_VERSION;
var RUNTIME_CACHE = 'citywalk-runtime-' + CACHE_VERSION;

/** 应用外壳：路径与 index.html 中的引用保持一致 */
var CORE_ASSETS = [
  './',
  'index.html',
  'css/style.css',
  'css/fonts.css',
  'js/data.js',
  'js/store.js',
  'js/state.js',
  'js/llm.js',
  'js/map.js',
  'js/views/index.js',
  'js/views/shared.js',
  'js/views/welcome.js',
  'js/views/recommend.js',
  'js/views/quiz.js',
  'js/views/result.js',
  'js/views/spot.js',
  'js/views/note-editor.js',
  'js/views/notes.js',
  'js/views/footprint.js',
  'js/views/settings.js',
  'js/app.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CORE_CACHE).then(function (cache) {
      // cache: 'reload' 跳过浏览器 HTTP 缓存，确保发版后预缓存拿到最新的 JS / CSS
      return Promise.all(CORE_ASSETS.map(function (url) {
        return fetch(new Request(url, { cache: 'reload' })).then(function (resp) {
          if (!resp || !resp.ok) throw new Error('precache failed: ' + url);
          return cache.put(url, resp);
        });
      }));
    }).then(function () {
      console.log('[CityWalk][SW] 应用外壳已缓存 ' + CORE_ASSETS.length + ' 项');
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== CORE_CACHE && key !== RUNTIME_CACHE) {
          console.log('[CityWalk][SW] 清理旧缓存 ' + key);
          return caches.delete(key);
        }
        return null;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('message', function (event) {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

/** 导航请求：网络优先，离线回退缓存页面 */
function networkFirstNavigation(request) {
  return fetch(request).then(function (resp) {
    var copy = resp.clone();
    caches.open(CORE_CACHE).then(function (cache) { cache.put('index.html', copy); });
    return resp;
  }).catch(function () {
    return caches.match('index.html').then(function (cached) {
      return cached || caches.match('./');
    });
  });
}

/** 同源静态资源：网络优先，失败回退缓存（发版后一次刷新即拿到新代码，离线仍可用） */
function networkFirstAsset(request) {
  return fetch(request).then(function (resp) {
    if (resp && resp.ok) {
      var copy = resp.clone();
      caches.open(CORE_CACHE).then(function (c) { c.put(request, copy); });
    }
    return resp;
  }).catch(function () {
    return caches.match(request);
  });
}

/** 跨域字体：stale-while-revalidate，失败不阻塞页面 */
function staleWhileRevalidate(request) {
  return caches.open(RUNTIME_CACHE).then(function (cache) {
    return cache.match(request).then(function (cached) {
      var network = fetch(request).then(function (resp) {
        if (resp && (resp.ok || resp.type === 'opaque')) cache.put(request, resp.clone());
        return resp;
      }).catch(function () { return cached; });
      return cached || network;
    });
  });
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirstAsset(request));
    return;
  }

  if (/(^|\.)fonts\.googleapis\.com$/.test(url.hostname) || /(^|\.)fonts\.gstatic\.com$/.test(url.hostname)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});
