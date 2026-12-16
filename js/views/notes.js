/*
 * notes.js —— 便签墙（自由拖动、筛选 FLIP 动画、补写入口）
 */

import D from '../data.js';
import S from '../store.js';
import L from '../llm.js';
import AppState from '../state.js';
import { esc, fmtTime, toast, go, mount } from './shared.js';
import { openNoteEditor } from './note-editor.js';

/* ================= 6. 便签墙 ================= */

/** 便签占位估算尺寸（找空位/紧凑网格共用） */
var NOTE_CELL_W = 240;
var NOTE_CELL_H = 220;

/**
 * 为新便签（x<0 待布局标记）分配空位：
 * 网格扫描已有便签占用的格子，新便签优先落入空闲格；格子用尽才随机（允许覆盖）
 */
function assignFreeSlots(notes, boardEl) {
  var bw = boardEl.clientWidth, bh = boardEl.clientHeight;
  if (!bw || !bh) return;
  var cols = Math.max(1, Math.floor(bw / NOTE_CELL_W));
  var rows = Math.max(1, Math.floor(bh / NOTE_CELL_H));
  var occupied = {};
  notes.forEach(function (n) {
    if (n.x >= 0) {
      var idx = Math.floor((n.y / 100 * bh) / NOTE_CELL_H) * cols + Math.floor((n.x / 100 * bw) / NOTE_CELL_W);
      occupied[idx] = true;
    }
  });
  notes.forEach(function (n) {
    if (n.x < 0) {
      var free = [];
      for (var i = 0; i < cols * rows; i++) { if (!occupied[i]) free.push(i); }
      if (free.length) {
        var slot = free[Math.floor(Math.random() * free.length)];
        occupied[slot] = true;
        var col = slot % cols, row = Math.floor(slot / cols);
        n.x = (col * NOTE_CELL_W + 8 + Math.random() * 20) / bw * 100;
        n.y = (row * NOTE_CELL_H + 8 + Math.random() * 24) / bh * 100;
      } else {
        // 没空间了：随机位置，允许覆盖
        n.x = 5 + Math.random() * 60;
        n.y = 5 + Math.random() * 50;
      }
      S.updateNote(n.id, { x: n.x, y: n.y });
      console.log('[CityWalk] 便签自动落位 id=' + n.id + ' → (' + n.x.toFixed(1) + '%, ' + n.y.toFixed(1) + '%)');
    }
  });
}

function renderNotes(el) {
  var notes = S.getNotes();
  var visited = S.getVisited();

  // 筛选状态（内存态，切页后保留）
  var filter = AppState.noteFilter || { city: 'all', type: 'all' };
  AppState.noteFilter = filter;

  // 已打卡但未写便签的打卡点 → 顶部待补区，支持旅行结束后一次性补贴
  var pending = [];
  Object.keys(visited).forEach(function (cityId) {
    var city = D.getCity(cityId);
    if (!city) return;
    visited[cityId].doneSpots.forEach(function (spotId) {
      if (!S.hasNoteForSpot(cityId, spotId)) {
        pending.push({ cityId: cityId, spotId: spotId, label: city.name + ' · ' + (D.getSpot(cityId, spotId) || {}).name });
      }
    });
  });

  var pendingHtml = pending.length
    ? '<div class="pending-strip">' + pending.map(function (p, i) {
        return '<span class="pending-chip" data-idx="' + i + '">✎ 补一张：' + esc(p.label) + '</span>';
      }).join('') + '</div>'
    : '';

  // 筛选 chips：城市只列出出现过便签的；类型分 全部/含照片/纯文字
  var noteCityIds = [];
  notes.forEach(function (n) { if (noteCityIds.indexOf(n.cityId) === -1) noteCityIds.push(n.cityId); });
  var cityChips = '<span class="filter-chip' + (filter.city === 'all' ? ' on' : '') + '" data-fcity="all">全部城市</span>' +
    noteCityIds.map(function (id) {
      var c = D.getCity(id);
      return '<span class="filter-chip' + (filter.city === id ? ' on' : '') + '" data-fcity="' + id + '">' + esc(c ? c.name : id) + '</span>';
    }).join('');
  var typeChips = [['all', '全部'], ['img', '含照片'], ['text', '纯文字']].map(function (t) {
    return '<span class="filter-chip' + (filter.type === t[0] ? ' on' : '') + '" data-ftype="' + t[0] + '">' + t[1] + '</span>';
  }).join('');

  var filtering = filter.city !== 'all' || filter.type !== 'all';

  mount(el, '' +
    '<h2 class="view-title">便签墙</h2>' +
    '<p class="view-subtitle">每一张便签，都是一小段旅途记忆</p>' +
    '<div class="notes-toolbar">' +
    '<span class="hint">🖐 ' + (filtering ? '筛选视图下便签按网格排列，切回「全部」恢复自由摆放' : '便签可以自由拖动摆放 · 悬停可编辑或删除') + '</span>' +
    '</div>' +
    (notes.length ? '<div class="filter-bar"><span class="filter-label">筛选</span>' + cityChips + '<span class="filter-sep"></span>' + typeChips + '</div>' : '') +
    pendingHtml +
    '<div class="cork-board" id="board">' +
    (notes.length ? '' : '<div class="cork-empty"><div class="big">软木板还空着</div><div>完成一次打卡后，来贴下第一张便签吧</div></div>') +
    '</div>');

  var board = el.querySelector('#board');

  // 待补 chips
  el.querySelectorAll('.pending-chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      var p = pending[parseInt(chip.getAttribute('data-idx'), 10)];
      openNoteEditor({ cityId: p.cityId, spotId: p.spotId }, function () { renderNotes(el); });
    });
  });

  // 新便签（x<0）自动找空位，避免覆盖已有便签
  assignFreeSlots(notes, board);

  // 渲染便签
  notes.forEach(function (n) {
    var city = D.getCity(n.cityId);
    var spot = D.getSpot(n.cityId, n.spotId);
    var noteEl = document.createElement('div');
    noteEl.className = 'sticky-note';
    noteEl.style.left = n.x + '%';
    noteEl.style.top = n.y + '%';
    noteEl.style.background = n.color;
    noteEl.style.transform = 'rotate(' + n.rotate + 'deg)';
    noteEl.setAttribute('data-id', n.id);
    noteEl._note = n; // 引用挂载，筛选动画时免查找
    noteEl.innerHTML = '' +
      '<div class="note-ops">' +
      '<button data-op="polish" title="AI 润色">✨</button>' +
      '<button data-op="edit" title="编辑">✎</button>' +
      '<button data-op="del" title="撕掉">✕</button>' +
      '</div>' +
      (n.img ? '<img class="note-img" src="' + n.img + '">' : '') +
      '<div class="note-text">' + esc(n.text) + '</div>' +
      (n.polished ? '<span class="polished-tag">AI 润色</span>' : '') +
      '<div class="note-meta"><span>' + esc(city ? city.name : '') + ' · ' + esc(spot ? spot.name : '') + '</span><span>' + fmtTime(n.createdAt).slice(5) + '</span></div>';
    board.appendChild(noteEl);
    bindNoteInteractions(noteEl, n, el, function () { return isFiltering(); });
  });

  /** 当前是否处于筛选视图 */
  function isFiltering() {
    return filter.city !== 'all' || filter.type !== 'all';
  }

  function matches(n) {
    if (filter.city !== 'all' && n.cityId !== filter.city) return false;
    if (filter.type === 'img' && !n.img) return false;
    if (filter.type === 'text' && n.img) return false;
    return true;
  }

  /**
   * 应用筛选（FLIP 重排动画）：
   * 符合的便签平移到紧凑网格（仅视图层 transform，不改动存储位置）；
   * 不符合的淡出隐藏；切回「全部」时各自飞回存储位置
   */
  function applyFilter(animate) {
    var bw = board.clientWidth, bh = board.clientHeight;
    var filteringNow = isFiltering();
    var visible = notes.filter(matches);
    var cols = Math.max(1, Math.floor(bw / NOTE_CELL_W));
    var targets = {};
    visible.forEach(function (n, i) {
      var col = i % cols, row = Math.floor(i / cols);
      targets[n.id] = { x: col * NOTE_CELL_W + 10, y: row * NOTE_CELL_H + 10 };
    });

    board.querySelectorAll('.sticky-note').forEach(function (noteEl) {
      var n = noteEl._note;
      if (!n) return;
      // 动画/无动画切换：过渡类由 CSS transition 承担，拖动时 dragging 类会禁用
      if (!animate) noteEl.classList.add('no-anim');
      if (targets[n.id]) {
        noteEl.style.display = '';
        // 强制 reflow 后再变 opacity，保证隐藏→显示的淡入生效
        void noteEl.offsetWidth;
        noteEl.style.opacity = '1';
        noteEl.style.pointerEvents = '';
        if (filteringNow) {
          var t = targets[n.id];
          var dx = t.x - (n.x / 100 * bw);
          var dy = t.y - (n.y / 100 * bh);
          noteEl.style.transform = 'translate(' + dx + 'px, ' + dy + 'px) rotate(0deg)';
          noteEl.style.cursor = 'default';
        } else {
          noteEl.style.transform = 'rotate(' + n.rotate + 'deg)';
          noteEl.style.cursor = 'grab';
        }
      } else {
        noteEl.style.opacity = '0';
        noteEl.style.pointerEvents = 'none';
        if (animate) {
          (function (target) {
            setTimeout(function () {
              if (!matches(target._note)) target.style.display = 'none';
            }, 320);
          })(noteEl);
        } else {
          noteEl.style.display = 'none';
        }
      }
      if (!animate) {
        // 下一帧恢复动画，避免影响后续交互
        (function (target) {
          requestAnimationFrame(function () { target.classList.remove('no-anim'); });
        })(noteEl);
      }
    });
  }

  // 筛选 chips 绑定
  el.querySelectorAll('[data-fcity]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      filter.city = chip.getAttribute('data-fcity');
      el.querySelectorAll('[data-fcity]').forEach(function (x) { x.classList.toggle('on', x === chip); });
      applyFilter(true);
    });
  });
  el.querySelectorAll('[data-ftype]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      filter.type = chip.getAttribute('data-ftype');
      el.querySelectorAll('[data-ftype]').forEach(function (x) { x.classList.toggle('on', x === chip); });
      applyFilter(true);
    });
  });

  // 首次进入若带筛选状态，直接应用（无动画）
  if (isFiltering()) applyFilter(false);
}

/** 便签拖动 + 操作按钮绑定（isFiltering 为函数，筛选视图下禁止拖动） */
function bindNoteInteractions(noteEl, note, viewEl, isFiltering) {
  var board = noteEl.parentElement;
  var dragging = false, moved = false, offsetX = 0, offsetY = 0;

  noteEl.addEventListener('pointerdown', function (e) {
    if (e.target.closest('.note-ops')) return; // 点操作按钮不进入拖动
    if (isFiltering && isFiltering()) return; // 筛选视图为临时排列，拖动无意义
    dragging = true;
    moved = false;
    noteEl.classList.add('dragging');
    noteEl.setPointerCapture(e.pointerId);
    var rect = noteEl.getBoundingClientRect();
    offsetX = e.clientX - rect.left;
    offsetY = e.clientY - rect.top;
  });

  noteEl.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    moved = true;
    var bRect = board.getBoundingClientRect();
    // 以百分比记录位置，窗口缩放时便签相对位置不变
    var x = ((e.clientX - bRect.left - offsetX) / bRect.width) * 100;
    var y = ((e.clientY - bRect.top - offsetY) / bRect.height) * 100;
    // 限制在板内
    x = Math.max(-2, Math.min(88, x));
    y = Math.max(-2, Math.min(85, y));
    noteEl.style.left = x + '%';
    noteEl.style.top = y + '%';
    noteEl.style.transform = 'rotate(0deg)';
    note._x = x; note._y = y;
  });

  noteEl.addEventListener('pointerup', function () {
    if (!dragging) return;
    dragging = false;
    noteEl.classList.remove('dragging');
    if (moved && note._x != null) {
      S.updateNote(note.id, { x: note._x, y: note._y, rotate: note.rotate });
    }
  });

  // 操作按钮
  noteEl.querySelectorAll('.note-ops button').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var op = btn.getAttribute('data-op');
      if (op === 'del') {
        S.deleteNote(note.id);
        noteEl.remove();
        toast('便签已撕掉');
      } else if (op === 'edit') {
        openNoteEditor({ cityId: note.cityId, spotId: note.spotId, note: note }, function () { renderNotes(viewEl); });
      } else if (op === 'polish') {
        if (!L.isConfigured()) { toast('请先在设置中配置大模型'); go('/settings'); return; }
        if (!note.text) { toast('这张便签没有文字内容'); return; }
        btn.textContent = '…';
        L.polishNote(note.text).then(function (polished) {
          if (polished && polished !== note.text) {
            S.updateNote(note.id, { text: polished, polished: true });
            toast('润色完成');
            renderNotes(viewEl);
          } else {
            btn.textContent = '✨';
            toast('润色结果与原文一致');
          }
        });
      }
    });
  });
}

export { renderNotes };
