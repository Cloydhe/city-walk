/*
 * note-editor.js —— 便签编辑器弹层（文字 / 图片压缩 / 颜色 / AI 润色）
 */

import D from '../data.js';
import S from '../store.js';
import L from '../llm.js';
import { esc, toast, go } from './shared.js';

/* ================= 便签编辑器（弹层组件） ================= */

/**
 * 打开便签编辑器
 * @param {Object} opts { cityId, spotId, note? } note 存在则为编辑模式
 * @param {Function} onSaved 保存成功回调
 */
function openNoteEditor(opts, onSaved) {
  var root = document.getElementById('modal-root');
  var city = D.getCity(opts.cityId);
  var spot = D.getSpot(opts.cityId, opts.spotId);
  var editing = opts.note || null;

  // 编辑器内临时状态：文本、图片、颜色、润色前原文
  var draft = {
    text: editing ? editing.text : '',
    img: editing ? editing.img : '',
    color: editing ? editing.color : D.NOTE_COLORS[0],
    originalText: null
  };

  var colorDots = D.NOTE_COLORS.map(function (c) {
    return '<div class="color-dot' + (draft.color === c ? ' picked' : '') + '" data-color="' + c + '" style="background:' + c + '"></div>';
  }).join('');

  root.innerHTML = '' +
    '<div class="modal-mask">' +
    '<div class="note-editor">' +
    '<h3>' + (editing ? '编辑便签' : '写张便签') + '</h3>' +
    '<p class="editor-for">📍 ' + esc(city.name) + ' · ' + esc(spot.name) + '</p>' +
    '<textarea id="ne-text" placeholder="随手记下此刻：看到的、吃到的、想到的…">' + esc(draft.text) + '</textarea>' +
    '<div class="img-drop" id="ne-img" title="点击上传照片">' +
    (draft.img ? '<img src="' + draft.img + '"><span class="reupload">点击换图</span>' : '<span>📷 点击上传照片（自动压缩）</span>') +
    '<input type="file" accept="image/*" id="ne-file" style="display:none">' +
    '</div>' +
    '<div class="color-row">' + colorDots + '</div>' +
    '<div class="editor-actions">' +
    '<button class="crayon-btn small cool" id="ne-polish" title="由大模型润色文案">✨ AI 润色</button>' +
    '<button class="crayon-btn small ghost hidden" id="ne-undo">撤销润色</button>' +
    '<span class="spacer"></span>' +
    '<button class="crayon-btn small ghost" id="ne-cancel">取消</button>' +
    '<button class="crayon-btn small primary" id="ne-save">贴上便签墙 📌</button>' +
    '</div>' +
    '</div>' +
    '</div>';

  var mask = root.querySelector('.modal-mask');
  var textarea = root.querySelector('#ne-text');
  var imgDrop = root.querySelector('#ne-img');
  var fileInput = root.querySelector('#ne-file');
  var polishBtn = root.querySelector('#ne-polish');
  var undoBtn = root.querySelector('#ne-undo');

  function close() { root.innerHTML = ''; }
  mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
  root.querySelector('#ne-cancel').addEventListener('click', close);

  textarea.addEventListener('input', function () { draft.text = textarea.value; });

  // 颜色选择
  root.querySelectorAll('.color-dot').forEach(function (dot) {
    dot.addEventListener('click', function () {
      draft.color = dot.getAttribute('data-color');
      root.querySelectorAll('.color-dot').forEach(function (x) { x.classList.remove('picked'); });
      dot.classList.add('picked');
    });
  });

  // 图片上传 → canvas 压缩为 base64（最长边 800px，控制 localStorage 体积）
  imgDrop.addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('change', function () {
    var file = fileInput.files[0];
    if (!file) return;
    console.log('[CityWalk] 选择图片 ' + file.name + ' 原始大小=' + Math.round(file.size / 1024) + 'KB');
    var reader = new FileReader();
    reader.onload = function (e) {
      var img = new Image();
      img.onload = function () {
        var max = 800;
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        draft.img = canvas.toDataURL('image/jpeg', 0.75);
        console.log('[CityWalk] 图片压缩完成 base64 大小=' + Math.round(draft.img.length / 1024) + 'KB');
        imgDrop.innerHTML = '<img src="' + draft.img + '"><span class="reupload">点击换图</span>';
        imgDrop.appendChild(fileInput);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });

  // AI 润色（记录原文支持撤销）
  polishBtn.addEventListener('click', function () {
    var text = textarea.value.trim();
    if (!text) { toast('先写点内容再润色吧'); return; }
    if (!L.isConfigured()) { toast('请先在设置中配置大模型'); go('/settings'); close(); return; }
    draft.originalText = text;
    polishBtn.disabled = true;
    polishBtn.textContent = '✨ 润色中…';
    L.polishNote(text).then(function (polished) {
      polishBtn.disabled = false;
      polishBtn.textContent = '✨ AI 润色';
      if (polished && polished !== text) {
        textarea.value = polished;
        draft.text = polished;
        undoBtn.classList.remove('hidden');
        toast('润色完成，不满意可撤销');
      } else {
        toast('润色结果与原文一致');
      }
    });
  });

  undoBtn.addEventListener('click', function () {
    if (draft.originalText != null) {
      textarea.value = draft.originalText;
      draft.text = draft.originalText;
      draft.originalText = null;
      undoBtn.classList.add('hidden');
    }
  });

  // 保存
  root.querySelector('#ne-save').addEventListener('click', function () {
    var text = textarea.value.trim();
    if (!text && !draft.img) { toast('便签不能为空，写点文字或贴张照片吧'); return; }

    if (editing) {
      var okU = S.updateNote(editing.id, { text: text, img: draft.img, color: draft.color, polished: draft.originalText != null || editing.polished });
      if (!okU) { toast('保存失败：本地存储空间不足，试试更小的图片', 3000); return; }
    } else {
      // 新便签：x/y=-1 为"待布局"标记，便签墙渲染时自动扫描找空位，避免覆盖已有便签
      var saved = S.addNote({
        cityId: opts.cityId,
        spotId: opts.spotId,
        text: text,
        img: draft.img,
        color: draft.color,
        x: -1,
        y: -1,
        rotate: (Math.random() * 8 - 4).toFixed(1),
        polished: draft.originalText != null
      });
      if (!saved) { toast('保存失败：本地存储空间不足，试试更小的图片', 3000); return; }
    }
    close();
    toast('📌 已贴上便签墙');
    if (typeof onSaved === 'function') onSaved();
  });
}

export { openNoteEditor };
