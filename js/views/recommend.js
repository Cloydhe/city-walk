/*
 * recommend.js —— 城市推荐主页（旅程横幅 + 城市图鉴）
 */

import D from '../data.js';
import S from '../store.js';
import L from '../llm.js';
import AppState from '../state.js';
import { esc, mount, go } from './shared.js';

/* ================= 2. 城市推荐主页（城市图鉴） ================= */

function renderRecommend(el) {
  var visited = S.getVisited();
  var visitedIds = Object.keys(visited);
  var trip = S.getTrip();
  var llmOn = L.isConfigured();

  // 当前旅程横幅
  var tripBanner = '';
  if (trip) {
    var tripCity = D.getCity(trip.cityId);
    if (tripCity) {
      var visit = visited[trip.cityId];
      var doneCount = visit ? visit.doneSpots.length : 0;
      tripBanner = '' +
        '<div class="trip-banner">' +
        '<div class="info">🎒 进行中的旅程：<strong>' + esc(tripCity.name) + '</strong> · 已打卡 ' + doneCount + '/' + tripCity.spots.length + ' 站</div>' +
        '<button class="crayon-btn small fresh" id="btn-continue-trip">继续旅程</button>' +
        '</div>';
    }
  }

  // 城市图鉴卡片：纯展示样式（无 hover 上浮、无手型），已游览盖章 + 明确的"看足迹"文字入口
  var cards = D.CITIES.map(function (c) {
    var isV = visitedIds.indexOf(c.id) !== -1;
    return '' +
      '<div class="city-card ' + (isV ? 'visited' : 'unvisited') + '" data-city="' + c.id + '">' +
      (isV ? '<span class="stamp">已打卡</span>' : '') +
      '<div class="city-glyph" style="background:' + (isV ? c.color : '#c9c2b4') + '">' + esc(c.name[0]) + '</div>' +
      '<div class="cname">' + esc(c.name) + '</div>' +
      '<div class="cslogan">' + esc(isV ? c.slogan : '待探索') + '</div>' +
      (isV ? '<span class="goto-foot" data-goto="' + c.id + '">看足迹 →</span>' : '') +
      '</div>';
  }).join('');

  mount(el, '' +
    '<h2 class="view-title">城市推荐</h2>' +
    '<p class="view-subtitle">回答五个小问题，让此刻的心情替你选一座城' + (llmOn ? '' : '（当前未配置大模型，将使用内置推荐逻辑）') + '</p>' +
    tripBanner +
    '<div class="recommend-hero">' +
    '<div class="grow">探索进度：已点亮 <strong style="color:var(--crayon-red);font-family:var(--font-hand);font-size:1.4rem">' + visitedIds.length + '</strong> / ' + D.CITIES.length + ' 座城市</div>' +
    '<button class="crayon-btn primary" id="btn-quiz">✦ 开始新一轮探索</button>' +
    '</div>' +
    '<div class="gallery-head">' +
    '<h3 class="gallery-title">🏙 城市图鉴</h3>' +
    '<p class="gallery-note">游览完成的城市会盖上印章，此处仅作收集展示</p>' +
    '</div>' +
    '<div class="city-grid">' + cards + '</div>');

  el.querySelector('#btn-quiz').addEventListener('click', function () { go('/recommend/quiz'); });
  var contBtn = el.querySelector('#btn-continue-trip');
  if (contBtn) {
    contBtn.addEventListener('click', function () {
      var t = S.getTrip();
      if (t) go('/spot/' + (t.currentIndex || 0));
    });
  }
  // 已游览城市的"看足迹"文字链 → 跳到足迹页对应城市
  el.querySelectorAll('.goto-foot').forEach(function (link) {
    link.addEventListener('click', function () {
      AppState.footCity = link.getAttribute('data-goto');
      go('/footprint');
    });
  });
}

export { renderRecommend };
