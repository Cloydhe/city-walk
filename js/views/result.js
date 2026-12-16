/*
 * result.js —— 推荐结果页（城市卡片 + 路线速览）
 */

import D from '../data.js';
import S from '../store.js';
import L from '../llm.js';
import M from '../map.js';
import { esc, mount, go } from './shared.js';

/* ================= 4. 推荐结果页 ================= */

function renderResult(el) {
  var res = AppState.result;
  if (!res || !D.getCity(res.cityId)) { go('/recommend/quiz'); return; }
  var city = D.getCity(res.cityId);
  var visited = S.getCityVisit(city.id);

  var spotRows = city.spots.map(function (s, i) {
    return '' +
      '<div class="spot-row">' +
      '<div class="num">' + (i + 1) + '</div>' +
      '<div><div class="sname">' + esc(s.name) + '</div><div class="sshort">' + esc(s.short) + '</div></div>' +
      '</div>';
  }).join('');

  mount(el, '' +
    '<h2 class="view-title">为你选好了</h2>' +
    '<p class="view-subtitle">缘分到了，就是这座城</p>' +
    '<div class="result-layout">' +
    '<div class="paper-card taped">' +
    '<div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">' +
    '<span class="result-city-name" style="color:' + city.color + '">' + esc(city.name) + '</span>' +
    (visited ? '<span class="stamp">已打卡</span>' : '') +
    '</div>' +
    '<p style="color:var(--ink-light);margin-top:6px">' + esc(city.slogan) + '</p>' +
    '<p class="result-reason">' + esc(res.reason) + '</p>' +
    '<span class="result-source">' + (res.source === 'ai' ? '🤖 大模型推荐' : '📒 内置推荐（配置大模型后可获得 AI 解读）') + '</span>' +
    '<div id="city-brief-zone"></div>' +
    '<h3 style="font-family:var(--font-hand);font-size:1.3rem;margin:14px 0 4px">热门打卡路线</h3>' +
    '<div class="spot-list">' + spotRows + '</div>' +
    '<div class="result-actions">' +
    '<button class="crayon-btn primary" id="btn-begin-trip">🎒 开始旅程</button>' +
    '<button class="crayon-btn ghost" id="btn-repick">换一个</button>' +
    '</div>' +
    '</div>' +
    '<div class="paper-card">' +
    '<h3 style="font-family:var(--font-hand);font-size:1.25rem;margin-bottom:10px;text-align:center">路线速览</h3>' +
    M.renderRouteMini(city) +
    '<p style="text-align:center;color:var(--ink-light);font-size:0.95rem;margin-top:8px">按编号顺序游览，路线已按顺路原则规划</p>' +
    '</div>' +
    '</div>');

  // 异步加载城市概览（AI 或预设），不阻塞首屏
  L.cityBrief(city).then(function (brief) {
    var zone = el.querySelector('#city-brief-zone');
    if (zone && brief && brief.routeTip) {
      zone.innerHTML = '<p style="color:var(--ink-light);font-size:0.98rem;border-left:4px solid ' + city.color + ';padding-left:12px;margin-bottom:6px">💡 ' + esc(brief.routeTip) + '</p>';
    }
  });

  el.querySelector('#btn-begin-trip').addEventListener('click', function () {
    S.saveTrip({ cityId: city.id, currentIndex: 0, startedAt: Date.now() });
    console.log('[CityWalk] 开始旅程 city=' + city.id);
    go('/spot/0');
  });
  el.querySelector('#btn-repick').addEventListener('click', function () {
    AppState.result = null;
    go('/recommend/quiz');
  });
}

export { renderResult };
