/**
 * app.js —— 路由与主控
 * hash 路由：#/welcome | #/recommend | #/recommend/quiz | #/recommend/result
 *           #/spot/:index | #/notes | #/footprint | #/settings
 */
import AppStore from './store.js';
import AppViews from './views/index.js';
import AppState from './state.js';
import AppData from './data.js';
import AppLLM from './llm.js';
import AppMap from './map.js';

const V = AppViews;
const S = AppStore;

// 暴露到 window：便于控制台调试与自动化冒烟测试（业务代码内部仍走模块引用）
window.AppData = AppData;
window.AppStore = AppStore;
window.AppLLM = AppLLM;
window.AppMap = AppMap;
window.AppViews = AppViews;
window.AppState = AppState;

/** 路由表：path → { render, tab }（tab 用于顶部导航高亮） */
var ROUTES = {
  '/welcome': { render: V.renderWelcome, bare: true },
  '/recommend': { render: V.renderRecommend, tab: 'recommend' },
  '/recommend/quiz': { render: V.renderQuiz, tab: 'recommend' },
  '/recommend/result': { render: V.renderResult, tab: 'recommend' },
  '/spot': { render: V.renderSpot, tab: 'recommend' },
  '/notes': { render: V.renderNotes, tab: 'notes' },
  '/footprint': { render: V.renderFootprint, tab: 'footprint' },
  '/settings': { render: V.renderSettings }
};

/** 解析 hash：返回 { path, param }，如 #/spot/2 → { path:'/spot', param:'2' } */
function parseHash() {
  var raw = location.hash.replace(/^#/, '') || '';
  var seg = raw.split('/').filter(Boolean); // ['spot','2']
  if (!seg.length) return { path: '', param: null };
  // 优先匹配两级路由（如 /recommend/quiz），否则匹配一级路由，剩余段作为参数（如 /spot/2 → param='2'）
  if (ROUTES['/' + seg[0] + '/' + seg[1]]) {
    return { path: '/' + seg[0] + '/' + seg[1], param: seg.slice(2).join('/') || null };
  }
  if (ROUTES['/' + seg[0]]) {
    return { path: '/' + seg[0], param: seg.slice(1).join('/') || null };
  }
  return { path: '', param: null };
}

/** 渲染当前路由对应视图 */
function route() {
  var container = document.getElementById('view-container');
  var header = document.getElementById('app-header');
  var r = parseHash();

  // 默认路由：未看过引导 → welcome；否则 → 城市推荐
  if (!r.path) {
    location.replace(S.isOnboarded() ? '#/recommend' : '#/welcome');
    return;
  }

  var def = ROUTES[r.path];
  if (!def) { location.replace('#/recommend'); return; }

  // 引导页隐藏顶部导航
  header.classList.toggle('hidden', !!def.bare);

  // 顶部 tab 高亮同步
  document.querySelectorAll('.tab-btn').forEach(function (btn) {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === def.tab);
  });

  console.log('[CityWalk] 路由切换 → ' + r.path + (r.param ? '/' + r.param : ''));
  def.render(container, r.param);
}

/** 全局导航代理：带 data-nav 属性的元素点击即跳转 */
function bindGlobalNav() {
  document.addEventListener('click', function (e) {
    var nav = e.target.closest('[data-nav]');
    if (nav) location.hash = nav.getAttribute('data-nav');
  });
}

/** 存储异常提示节流（配额溢出等可能连续触发） */
var lastStoreWarn = 0;
function onStoreError(kind, err) {
  var now = Date.now();
  if (now - lastStoreWarn < 5000) return;
  lastStoreWarn = now;
  console.error('[CityWalk] 存储写入异常，kind=' + kind, err);
  V.toast('本地存储写入失败，可能是可用空间不足，试试更小的图片', 3500);
}

/** 注册 Service Worker：仅 http(s) 环境生效，file:// 直接打开时跳过 */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'http:' && location.protocol !== 'https:') {
    console.log('[CityWalk][PWA] 非 http(s) 环境，跳过 Service Worker 注册');
    return;
  }
  // 新版本 Service Worker 接管后自动刷新一次，避免页面停留在旧缓存（首次安装不触发）
  var hadController = !!navigator.serviceWorker.controller;
  var refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (!hadController || refreshing) return;
    refreshing = true;
    console.log('[CityWalk][PWA] Service Worker 已更新，自动刷新页面');
    window.location.reload();
  });
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('service-worker.js').then(function (reg) {
      console.log('[CityWalk][PWA] Service Worker 注册成功 scope=' + reg.scope);
    }).catch(function (e) {
      console.warn('[CityWalk][PWA] Service Worker 注册失败', e);
    });
  });
}

function init() {
  console.log('[CityWalk] 应用启动，时间=' + new Date().toLocaleString('zh-CN'));
  bindGlobalNav();
  window.addEventListener('hashchange', route);
  S.onError(onStoreError);
  registerServiceWorker();
  // 初始化存储（IndexedDB 打开 + 旧数据迁移），就绪后再渲染首屏
  S.init().then(route);
}

// DOM 就绪后启动
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
