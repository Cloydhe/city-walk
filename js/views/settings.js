/*
 * settings.js —— 设置页（大模型配置、数据导出导入、清空）
 */

import D from '../data.js';
import S from '../store.js';
import L from '../llm.js';
import AppState from '../state.js';
import { esc, mount, toast, go, downloadFile, fileStamp } from './shared.js';

/* ================= 8. 设置页 ================= */

function renderSettings(el) {
  var s = S.getSettings();
  var llm = s.llm || {};
  var configured = L.isConfigured();
  var providers = D.LLM_PROVIDERS;
  // 根据已保存的 baseUrl 反推服务商，未匹配则视为自定义
  var currentProvider = providers.find(function (p) { return p.baseUrl && p.baseUrl === llm.baseUrl; }) ||
    providers.find(function (p) { return p.id === 'custom'; });

  // 服务商选择卡片
  var providerCards = providers.map(function (p) {
    var on = currentProvider && currentProvider.id === p.id;
    return '<div class="provider-card' + (on ? ' on' : '') + '" data-pid="' + p.id + '">' +
      '<div class="pname">' + esc(p.name) + '</div>' +
      '<div class="phint">' + esc(p.keyHint) + '</div>' +
      '</div>';
  }).join('');

  // 模型字段：预设服务商 → 下拉；自定义 → 输入框
  var isCustom = currentProvider && currentProvider.id === 'custom';
  var modelField = isCustom
    ? '<input id="set-model" type="text" value="' + esc(llm.model || '') + '" placeholder="如 gpt-4o-mini">'
    : '<select id="set-model">' + currentProvider.models.map(function (m) {
        return '<option value="' + m + '"' + (llm.model === m ? ' selected' : '') + '>' + m + '</option>';
      }).join('') + '</select>';

  mount(el, '' +
    '<h2 class="view-title">设置</h2>' +
    '<p class="view-subtitle">配置大模型后，推荐、指南与润色都将由 AI 驱动</p>' +
    '<div class="paper-card taped settings-card">' +
    '<span class="llm-status ' + (configured ? 'on' : 'off') + '"><span class="dot"></span>' + (configured ? '大模型已接入' : '未配置大模型 · 当前使用内置内容') + '</span>' +
    '<div class="form-row"><label>服务商 <span class="req">*</span></label>' +
    '<div class="provider-row">' + providerCards + '</div></div>' +
    '<div class="form-row"><label>API 地址 <span class="req">*</span></label>' +
    '<input id="set-base" type="text" value="' + esc(llm.baseUrl || '') + '" placeholder="选择服务商后自动填充"' + (isCustom ? '' : ' readonly') + '></div>' +
    '<div class="form-row"><label>模型 <span class="req">*</span></label>' + modelField + '</div>' +
    '<div class="form-row"><label>API Key <span class="req">*</span></label>' +
    '<input id="set-key" type="password" value="' + esc(llm.apiKey || '') + '" placeholder="填入服务商平台的 API Key"></div>' +
    '<div class="settings-actions">' +
    '<button class="crayon-btn small primary" id="btn-save-settings">保存配置</button>' +
    '<button class="crayon-btn small cool" id="btn-test-llm">测试连接</button>' +
    '</div>' +
    '<div class="danger-zone">' +
    '<h3 style="font-family:var(--font-hand);margin-bottom:10px">数据管理</h3>' +
    '<p class="form-note" style="margin-bottom:12px">旅程数据保存在本机浏览器（' + (S.mode() === 'idb' ? 'IndexedDB' : 'localStorage 降级模式') + '），不上传服务器；可导出 JSON 备份，换设备后导入恢复。</p>' +
    '<div class="data-actions">' +
    '<button class="crayon-btn small cool" id="btn-export-data">⬇ 导出旅程数据</button>' +
    '<button class="crayon-btn small cool" id="btn-import-data">⬆ 导入备份</button>' +
    '<input type="file" accept="application/json,.json" id="import-file" class="hidden">' +
    '</div>' +
    '<button class="crayon-btn small ghost" id="btn-clear-all" style="border-color:var(--crayon-red);color:var(--crayon-red);margin-top:14px">清空全部数据</button>' +
    '</div>' +
    '</div>');

  // 切换服务商：记录选择并重渲染（baseUrl 与模型选项随之更新），保留已填的 API Key
  el.querySelectorAll('.provider-card').forEach(function (card) {
    card.addEventListener('click', function () {
      var p = providers.find(function (x) { return x.id === card.getAttribute('data-pid'); });
      var cur = S.getSettings();
      cur.llm = {
        providerId: p.id,
        baseUrl: p.baseUrl,
        apiKey: el.querySelector('#set-key').value.trim(), // 保留已输入的 Key
        model: p.models.length ? p.models[0] : ''
      };
      S.saveSettings(cur);
      renderSettings(el);
    });
  });

  function collect() {
    return {
      llm: {
        providerId: currentProvider ? currentProvider.id : 'custom',
        baseUrl: el.querySelector('#set-base').value.trim(),
        apiKey: el.querySelector('#set-key').value.trim(),
        model: el.querySelector('#set-model').value.trim()
      }
    };
  }

  el.querySelector('#btn-save-settings').addEventListener('click', function () {
    S.saveSettings(collect());
    console.log('[CityWalk] 设置已保存');
    toast('设置已保存');
    renderSettings(el);
  });

  el.querySelector('#btn-test-llm').addEventListener('click', function () {
    var btn = this;
    S.saveSettings(collect()); // 先保存再测
    btn.disabled = true;
    btn.textContent = '测试中…';
    L.testConnection().then(function () {
      toast('✅ 大模型连接成功');
    }).catch(function (e) {
      toast('❌ 连接失败：' + e.message, 3500);
    }).then(function () {
      btn.disabled = false;
      btn.textContent = '测试连接';
      renderSettings(el);
    });
  });

  // 导出整份旅程数据为 JSON 备份
  el.querySelector('#btn-export-data').addEventListener('click', function () {
    var payload = S.exportData();
    var noteCount = (payload.data.notes || []).length;
    downloadFile('拾光漫步-旅程备份-' + fileStamp() + '.json',
      JSON.stringify(payload, null, 2), 'application/json');
    console.log('[CityWalk] 导出旅程数据，城市=' + Object.keys(payload.data.visited || {}).length + ' 便签=' + noteCount);
    toast('已导出 JSON 备份（' + noteCount + ' 张便签）');
  });

  // 导入备份：整体覆盖当前数据，导入后刷新应用
  var importInput = el.querySelector('#import-file');
  el.querySelector('#btn-import-data').addEventListener('click', function () { importInput.click(); });
  importInput.addEventListener('change', function () {
    var file = importInput.files && importInput.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var payload;
      try {
        payload = JSON.parse(reader.result);
      } catch (e) {
        toast('❌ 文件不是有效的 JSON', 3000);
        return;
      }
      var noteCount = payload && payload.data && Array.isArray(payload.data.notes) ? payload.data.notes.length : 0;
      if (!confirm('导入将覆盖当前全部旅程数据（备份含 ' + noteCount + ' 张便签），确定继续吗？')) return;
      S.importData(payload).then(function (res) {
        console.log('[CityWalk] 导入备份完成 items=' + res.count);
        toast('✅ 导入成功，正在刷新…');
        setTimeout(function () { location.reload(); }, 600);
      }).catch(function (e) {
        toast('❌ 导入失败：' + e.message, 3500);
      });
    };
    reader.readAsText(file);
    importInput.value = '';
  });

  el.querySelector('#btn-clear-all').addEventListener('click', function () {
    if (confirm('确定清空全部游览记录、便签与设置吗？此操作不可恢复。')) {
      S.clearAll().then(function () {
        Object.keys(AppState).forEach(function (k) { delete AppState[k]; });
        toast('已清空，重新开始吧');
        setTimeout(function () {
          location.hash = '#/welcome';
          location.reload();
        }, 300);
      });
    }
  });
}

export { renderSettings };
