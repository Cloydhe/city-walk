/*
 * spot.js —— 打卡点详情页（指南 + 地图 + 打卡操作）
 */

import D from '../data.js';
import S from '../store.js';
import L from '../llm.js';
import M from '../map.js';
import AppState from '../state.js';
import { esc, mount, go, toast } from './shared.js';
import { openNoteEditor } from './note-editor.js';

/* ================= 5. 打卡点详情页 ================= */

function renderSpot(el, indexStr) {
  var trip = S.getTrip();
  if (!trip) { go('/recommend'); return; }
  var city = D.getCity(trip.cityId);
  var idx = parseInt(indexStr, 10) || 0;
  if (!city || idx < 0 || idx >= city.spots.length) { go('/recommend'); return; }

  // 同步行程进度
  trip.currentIndex = idx;
  S.saveTrip(trip);

  var spot = city.spots[idx];
  var visit = S.getCityVisit(city.id);
  var done = visit && visit.doneSpots.indexOf(spot.id) !== -1;
  var hasNote = S.hasNoteForSpot(city.id, spot.id);
  var isLast = idx === city.spots.length - 1;

  mount(el, '' +
    '<div class="spot-header">' +
    '<span class="spot-progress-tag">第 ' + (idx + 1) + ' / ' + city.spots.length + ' 站</span>' +
    '<h2 class="view-title" style="margin-bottom:0">' + esc(spot.name) + '</h2>' +
    (done ? '<span class="stamp">已打卡</span>' : '') +
    '</div>' +
    '<p class="view-subtitle">' + esc(city.name) + ' · ' + esc(spot.short) + '</p>' +
    '<div class="spot-layout">' +
    // 左栏：指南内容（AI/预设异步填充）
    '<div class="paper-card taped" id="guide-card">' +
    '<div class="guide-block"><div class="gtitle"><span class="dot" style="background:var(--crayon-blue)"></span>打卡点介绍</div><p class="gtext" data-f="intro">' + esc(spot.intro) + '</p></div>' +
    '<div class="guide-block"><div class="gtitle"><span class="dot" style="background:var(--crayon-red)"></span>注意事项</div><p class="gtext" data-f="tips">' + esc(spot.tips) + '</p></div>' +
    '<div class="guide-block"><div class="gtitle"><span class="dot" style="background:var(--crayon-green)"></span>路线与交通</div><p class="gtext" data-f="transport">' + esc(spot.transport) + '</p></div>' +
    '<div class="guide-block"><div class="gtitle"><span class="dot" style="background:var(--crayon-purple)"></span>私藏建议</div><p class="gtext" data-f="extra">' + esc(spot.extra) + '</p></div>' +
    '<span class="result-source" id="guide-source">加载中…</span>' +
    '</div>' +
    // 右栏：城市地图 + 操作
    '<div class="spot-side">' +
    '<div class="paper-card">' + M.renderCityMap(city, { doneSpots: visit ? visit.doneSpots : [], highlightIndex: idx }) +
    '<p class="map-caption">橙色为待打卡，绿色为已完成</p></div>' +
    '<div class="paper-card">' +
    '<h3 style="font-family:var(--font-hand);font-size:1.25rem;margin-bottom:12px">到此一游？</h3>' +
    '<div style="display:flex;gap:12px;flex-wrap:wrap">' +
    (done
      ? '<button class="crayon-btn small" id="btn-note">' + (hasNote ? '✎ 再写一张便签' : '✎ 补写便签') + '</button>'
      : '<button class="crayon-btn small fresh" id="btn-done">✓ 完成打卡</button>' +
        '<button class="crayon-btn small primary" id="btn-done-note">📸 打卡并写便签</button>') +
    '</div>' +
    '<div style="display:flex;gap:12px;margin-top:14px;flex-wrap:wrap">' +
    (idx > 0 ? '<button class="crayon-btn small ghost" id="btn-prev-spot">← 上一站</button>' : '') +
    (!isLast ? '<button class="crayon-btn small ghost" id="btn-next-spot">下一站 →</button>' : '') +
    '</div>' +
    '</div>' +
    '</div>' +
    '</div>');

  // 异步刷新指南（大模型覆盖预设）
  L.spotGuide(city.name, spot).then(function (g) {
    var card = el.querySelector('#guide-card');
    if (!card) return;
    card.querySelector('[data-f="intro"]').textContent = g.intro;
    card.querySelector('[data-f="tips"]').textContent = g.tips;
    card.querySelector('[data-f="transport"]').textContent = g.transport;
    card.querySelector('[data-f="extra"]').textContent = g.extra;
    var src = card.querySelector('#guide-source');
    src.textContent = g.source === 'ai' ? '🤖 内容来自大模型' : '📒 内置内容（配置大模型后可获得 AI 实时解读）';
  });

  /** 打卡完成后的流转：最后一站 → 旅程完成；否则提示前往下一站 */
  function afterDone() {
    if (isLast) {
      S.clearTrip();
      toast('🎉 ' + city.name + '全部打卡完成！去足迹页看看吧', 3000);
      console.log('[CityWalk] 城市旅程完成 city=' + city.id);
      AppState.footCity = city.id;
      go('/footprint');
    } else {
      toast('打卡成功！下一站：' + city.spots[idx + 1].name);
      go('/spot/' + (idx + 1));
    }
  }

  var btnDone = el.querySelector('#btn-done');
  if (btnDone) btnDone.addEventListener('click', function () { S.markSpotDone(city.id, spot.id); afterDone(); });

  var btnDoneNote = el.querySelector('#btn-done-note');
  if (btnDoneNote) btnDoneNote.addEventListener('click', function () {
    S.markSpotDone(city.id, spot.id);
    openNoteEditor({ cityId: city.id, spotId: spot.id }, afterDone);
  });

  var btnNote = el.querySelector('#btn-note');
  if (btnNote) btnNote.addEventListener('click', function () {
    openNoteEditor({ cityId: city.id, spotId: spot.id }, function () { renderSpot(el, indexStr); });
  });

  var prev = el.querySelector('#btn-prev-spot');
  if (prev) prev.addEventListener('click', function () { go('/spot/' + (idx - 1)); });
  var next = el.querySelector('#btn-next-spot');
  if (next) next.addEventListener('click', function () { go('/spot/' + (idx + 1)); });
}

export { renderSpot };
