/*
 * footprint.js —— 足迹页（统计、成就、地图、海报导出）
 */

import D from '../data.js';
import S from '../store.js';
import M from '../map.js';
import AppState from '../state.js';
import { esc, fmtTime, toast, go, mount, fileStamp } from './shared.js';

/* ================= 7. 足迹 ================= */

/* ---------- 7.1 成就展示 ---------- */

/** 单条成就进度：value 封顶 target，percent 用于进度条 */
function achievementState(ach, stats) {
  var value = stats[ach.metric] || 0;
  return {
    value: Math.min(value, ach.target),
    target: ach.target,
    done: value >= ach.target,
    percent: Math.min(100, Math.round(value / ach.target * 100))
  };
}

/** 成就卡片墙 */
function renderAchievements(stats) {
  var doneCount = 0;
  var cards = D.ACHIEVEMENTS.map(function (ach) {
    var st = achievementState(ach, stats);
    if (st.done) doneCount++;
    return '' +
      '<div class="achieve-card' + (st.done ? ' done' : '') + '">' +
      '<div class="achieve-icon">' + ach.icon + '</div>' +
      '<div class="achieve-body">' +
      '<div class="achieve-title">' + esc(ach.title) + '</div>' +
      '<div class="achieve-desc">' + esc(ach.desc) + '</div>' +
      '<div class="achieve-bar"><span style="width:' + st.percent + '%"></span></div>' +
      '<div class="achieve-progress">' + st.value + ' / ' + st.target + (st.done ? ' · 已达成' : '') + '</div>' +
      '</div>' +
      '</div>';
  }).join('');

  return '' +
    '<div class="achieve-section">' +
    '<div class="gallery-head">' +
    '<h3 class="gallery-title">🏅 打卡成就</h3>' +
    '<p class="gallery-note">已点亮 ' + doneCount + ' / ' + D.ACHIEVEMENTS.length + ' 枚，继续出发解锁更多</p>' +
    '</div>' +
    '<div class="achieve-grid">' + cards + '</div>' +
    '</div>';
}

/* ---------- 7.2 足迹海报 ---------- */

var POSTER_W = 1000;
var POSTER_H = 1400;

/** 海报内嵌地图 SVG 的样式（脱离页面 CSS 也能正确栅格化文字） */
var POSTER_SVG_CSS =
  '.map-city-label{font-size:13px;fill:#7a6f63;font-family:"KaiTi","PingFang SC",sans-serif;' +
  'stroke:#fbf3e2;stroke-width:2.4px;paint-order:stroke;stroke-linejoin:round}' +
  '.map-city-label.visited{fill:#d94f3d;font-weight:bold}' +
  '.city-spot-num{font-size:15px;font-weight:bold;fill:#fff8ec;text-anchor:middle;font-family:"KaiTi","PingFang SC",sans-serif}' +
  '.city-spot-label{font-size:14px;fill:#4a4039;text-anchor:middle;font-family:"KaiTi","PingFang SC",sans-serif}';

/** 把页面中的手绘地图 SVG 转成可绘制到 canvas 的 Image */
function mapSvgToImage(svgEl) {
  return new Promise(function (resolve, reject) {
    if (!svgEl) { reject(new Error('NO_MAP')); return; }
    var clone = svgEl.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    var style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    style.textContent = POSTER_SVG_CSS;
    clone.insertBefore(style, clone.firstChild);
    var xml = new XMLSerializer().serializeToString(clone);
    var img = new Image();
    img.onload = function () { resolve(img); };
    img.onerror = function () { reject(new Error('SVG_RASTER_FAILED')); };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
  });
}

/** 手绘感圆角矩形路径 */
function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * 生成足迹海报（canvas → PNG dataURL）
 * @param {Object} opts { svgEl, stats, caption, cityName, mode }
 */
function buildFootprintPoster(opts) {
  // 地图栅格化失败也继续生成纯文字海报，保证功能可用
  return mapSvgToImage(opts.svgEl).catch(function (e) {
    console.warn('[CityWalk] 地图栅格化失败，生成无地图海报', e.message);
    return null;
  }).then(function (mapImg) {
    var stats = opts.stats;
    var canvas = document.createElement('canvas');
    canvas.width = POSTER_W;
    canvas.height = POSTER_H;
    var ctx = canvas.getContext('2d');
    var handFont = '"Ma Shan Zheng", "STKaiti", "KaiTi", "PingFang SC", cursive';
    var bodyFont = '"Zhi Mang Xing", "KaiTi", "PingFang SC", sans-serif';

    // 纸张底色 + 噪点点缀
    ctx.fillStyle = '#f9f3e5';
    ctx.fillRect(0, 0, POSTER_W, POSTER_H);
    ctx.fillStyle = 'rgba(74,64,57,0.07)';
    for (var y = 90; y < POSTER_H - 60; y += 34) {
      for (var x = 80; x < POSTER_W - 60; x += 34) {
        ctx.beginPath();
        ctx.arc(x + (y % 68 ? 8 : 0), y, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 手绘外框
    ctx.strokeStyle = '#4a4039';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    roundRectPath(ctx, 36, 36, POSTER_W - 72, POSTER_H - 72, 30);
    ctx.stroke();

    // 顶部胶带装饰
    ctx.save();
    ctx.translate(POSTER_W / 2, 62);
    ctx.rotate(-2.5 * Math.PI / 180);
    ctx.fillStyle = 'rgba(242,193,78,0.85)';
    ctx.fillRect(-130, -24, 260, 48);
    ctx.restore();

    // 标题与副标题
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#d94f3d';
    ctx.font = '76px ' + handFont;
    ctx.fillText('拾光漫步', POSTER_W / 2, 205);
    ctx.fillStyle = '#7a6f63';
    ctx.font = '30px ' + bodyFont;
    ctx.fillText(opts.mode === 'china' ? '我的全国足迹' : '我的城市足迹 · ' + (opts.cityName || ''), POSTER_W / 2, 260);
    ctx.font = '24px ' + bodyFont;
    ctx.fillText(fmtTime(Date.now()).slice(0, 10), POSTER_W / 2, 302);

    // 四项统计
    var items = [
      [stats.cities, '游览城市'],
      [stats.spots, '打卡景点'],
      [stats.notes, '便签'],
      [stats.streak, '连续打卡（天）']
    ];
    var cellW = 200;
    var startX = POSTER_W / 2 - cellW * 2;
    items.forEach(function (it, i) {
      var cx = startX + cellW * i + cellW / 2;
      ctx.fillStyle = '#d94f3d';
      ctx.font = '58px ' + handFont;
      ctx.fillText(String(it[0]), cx, 410);
      ctx.fillStyle = '#7a6f63';
      ctx.font = '22px ' + bodyFont;
      ctx.fillText(it[1], cx, 448);
    });

    // 虚线分隔
    ctx.save();
    ctx.strokeStyle = '#b9ac9c';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(110, 486);
    ctx.lineTo(POSTER_W - 110, 486);
    ctx.stroke();
    ctx.restore();

    // 地图卡片
    var boxX = 90, boxY = 516, boxW = POSTER_W - 180, boxH = 600;
    ctx.fillStyle = '#fffdf6';
    roundRectPath(ctx, boxX, boxY, boxW, boxH, 24);
    ctx.fill();
    ctx.strokeStyle = '#4a4039';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    if (mapImg) {
      // 等比缩放并居中
      var pad = 26;
      var scale = Math.min((boxW - pad * 2) / mapImg.width, (boxH - pad * 2) / mapImg.height);
      var dw = mapImg.width * scale, dh = mapImg.height * scale;
      ctx.drawImage(mapImg, boxX + (boxW - dw) / 2, boxY + (boxH - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = '#7a6f63';
      ctx.font = '28px ' + bodyFont;
      ctx.fillText('地图暂时画不出来，但路已经走过啦', POSTER_W / 2, boxY + boxH / 2);
    }

    // 地图说明
    ctx.fillStyle = '#7a6f63';
    ctx.font = '28px ' + bodyFont;
    ctx.fillText(opts.caption || '', POSTER_W / 2, boxY + boxH + 52);

    // 成就摘要
    var earned = D.ACHIEVEMENTS.filter(function (a) {
      return (stats[a.metric] || 0) >= a.target;
    });
    ctx.fillStyle = '#4a4039';
    ctx.font = '26px ' + bodyFont;
    ctx.fillText('已点亮成就 ' + earned.length + ' / ' + D.ACHIEVEMENTS.length +
      ' 枚 · 累计打卡 ' + stats.checkinDays + ' 天', POSTER_W / 2, boxY + boxH + 104);

    // 底部署名
    ctx.fillStyle = '#b9ac9c';
    ctx.font = '22px ' + bodyFont;
    ctx.fillText('拾光漫步 · 把每一次出发走成值得回味的故事', POSTER_W / 2, POSTER_H - 64);

    return canvas.toDataURL('image/png');
  });
}

/** 海报预览弹层 */
function openPosterModal(dataUrl) {
  var root = document.getElementById('modal-root');
  root.innerHTML = '' +
    '<div class="modal-mask">' +
    '<div class="poster-modal">' +
    '<h3>足迹海报</h3>' +
    '<p class="editor-for">长按图片或点击下方按钮保存分享</p>' +
    '<div class="poster-scroll"><img class="poster-img" src="' + dataUrl + '" alt="我的足迹海报"></div>' +
    '<div class="editor-actions">' +
    '<span class="spacer"></span>' +
    '<button class="crayon-btn small ghost" id="poster-close">关闭</button>' +
    '<button class="crayon-btn small primary" id="poster-download">💾 下载图片</button>' +
    '</div></div></div>';

  var mask = root.querySelector('.modal-mask');
  function close() { root.innerHTML = ''; }
  mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
  root.querySelector('#poster-close').addEventListener('click', close);
  root.querySelector('#poster-download').addEventListener('click', function () {
    var a = document.createElement('a');
    a.href = dataUrl;
    a.download = '拾光漫步-足迹海报-' + fileStamp() + '.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('海报已保存到下载目录');
  });
}

function renderFootprint(el) {
  var visited = S.getVisited();
  var visitedIds = Object.keys(visited);

  if (!visitedIds.length) {
    mount(el, '' +
      '<h2 class="view-title">足迹</h2>' +
      '<p class="view-subtitle">走过的路，都会在这里连成线</p>' +
      '<div class="empty-box"><div class="big">还没有游览记录</div><div>从一次城市推荐开始你的第一段旅程吧</div>' +
      '<button class="crayon-btn primary" id="btn-go-quiz">✦ 开始探索</button></div>');
    el.querySelector('#btn-go-quiz').addEventListener('click', function () { go('/recommend/quiz'); });
    return;
  }

  // 视图模式：city=城市地图 / china=中国全景；默认城市取指定或最近游览
  var st = AppState;
  var mode = st.footMode || 'city';
  var currentCityId = st.footCity && visited[st.footCity] ? st.footCity : visitedIds[visitedIds.length - 1];

  // 统计：城市数、景点数、便签数、连续打卡天数（含累计打卡天数用于海报）
  var stats = S.getStats();

  // 城市切换器
  var switcher = visitedIds.map(function (id) {
    var c = D.getCity(id);
    return c ? '<button class="city-switch-btn' + (mode === 'city' && id === currentCityId ? ' on' : '') + '" data-city="' + id + '">' + esc(c.name) + '</button>' : '';
  }).join('');

  // 当前视图说明（地图下方 + 海报共用）
  var caption, posterCaption;
  var mapHtml;
  if (mode === 'china') {
    mapHtml = M.renderChinaMap(D.CITIES, visitedIds);
    caption = '中国全景 · 红点为已打卡城市（点击可查看详情）';
    posterCaption = '中国全景 · 已点亮 ' + visitedIds.length + ' 座城市';
  } else {
    var city = D.getCity(currentCityId);
    mapHtml = M.renderCityMap(city, { doneSpots: visited[currentCityId].doneSpots });
    var v = visited[currentCityId];
    caption = esc(city.name) + ' · 打卡 ' + v.doneSpots.length + '/' + city.spots.length + ' 站 · ' + fmtTime(v.visitedAt).slice(0, 10);
    posterCaption = city.name + ' · 打卡 ' + v.doneSpots.length + '/' + city.spots.length + ' 站';
  }

  // 地图切换按钮：文案与无障碍描述随当前视图切换
  var toggleText = mode === 'china' ? '🏙 看城市路线' : '🗺 中国全景';
  var toggleLabel = mode === 'china' ? '切换到城市路线地图' : '切换到中国全景地图';

  mount(el, '' +
    '<h2 class="view-title">足迹</h2>' +
    '<p class="view-subtitle">走过的城市与路线，都值得收藏</p>' +
    '<div class="foot-stats">' +
    '<div class="stat-item"><div class="num">' + stats.cities + '</div><div class="lbl">游览城市</div></div>' +
    '<div class="stat-item"><div class="num">' + stats.spots + '</div><div class="lbl">打卡景点</div></div>' +
    '<div class="stat-item"><div class="num">' + stats.notes + '</div><div class="lbl">便签</div></div>' +
    '<div class="stat-item"><div class="num">' + stats.streak + '</div><div class="lbl">连续打卡（天）</div></div>' +
    '</div>' +
    '<div class="foot-toolbar">' +
    '<div class="city-switcher">' + switcher + '</div>' +
    '<span class="spacer"></span>' +
    '<button class="crayon-btn small cool" id="btn-poster">🖼 生成海报</button>' +
    '<button class="crayon-btn small ' + (mode === 'china' ? 'fresh' : 'cool') + '" id="btn-toggle-map" aria-label="' + toggleLabel + '" title="' + toggleLabel + '">' + toggleText + '</button>' +
    '</div>' +
    '<div class="map-frame">' + mapHtml + '<p class="map-caption">' + caption + '</p></div>' +
    renderAchievements(stats));

  el.querySelectorAll('.city-switch-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      st.footMode = 'city';
      st.footCity = btn.getAttribute('data-city');
      renderFootprint(el);
    });
  });

  // 生成并下载 / 分享海报
  el.querySelector('#btn-poster').addEventListener('click', function () {
    var btn = this;
    btn.disabled = true;
    btn.textContent = '🖼 生成中…';
    buildFootprintPoster({
      svgEl: el.querySelector('.map-frame svg'),
      stats: stats,
      caption: posterCaption,
      cityName: mode === 'china' ? '' : D.getCity(currentCityId).name,
      mode: mode
    }).then(function (url) {
      btn.disabled = false;
      btn.textContent = '🖼 生成海报';
      openPosterModal(url);
      console.log('[CityWalk] 足迹海报已生成 mode=' + mode + ' 大小=' + Math.round(url.length / 1024) + 'KB');
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = '🖼 生成海报';
      console.error('[CityWalk] 海报生成失败', e);
      toast('海报生成失败，请重试');
    });
  });

  el.querySelector('#btn-toggle-map').addEventListener('click', function () {
    st.footMode = mode === 'china' ? 'city' : 'china';
    renderFootprint(el);
  });

  // 中国全景中点击已游览城市 → 切到该城市路线
  if (mode === 'china') {
    el.querySelectorAll('.map-city.visited').forEach(function (g) {
      g.addEventListener('click', function () {
        st.footMode = 'city';
        st.footCity = g.getAttribute('data-city');
        renderFootprint(el);
      });
    });
  }
}

export { renderFootprint };
