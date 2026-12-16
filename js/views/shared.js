/*
 * shared.js —— 视图层公共工具
 * HTML 转义、时间格式化、轻提示、跳转、渲染挂载、文件下载
 */


/* ================= 工具函数 ================= */

/** HTML 转义，防止便签文本注入 */
function esc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** 时间格式化：YYYY-MM-DD HH:mm（前端展示统一此格式） */
function fmtTime(ts) {
  var d = new Date(ts);
  function p(n) { return n < 10 ? '0' + n : '' + n; }
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
    ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

/** 轻提示 */
function toast(msg, ms) {
  var root = document.getElementById('toast-root');
  var el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(function () {
    el.classList.add('leaving');
    setTimeout(function () { el.remove(); }, 300);
  }, ms || 2200);
}

/** 跳转 */
function go(hash) { location.hash = '#' + hash; }

/** 触发浏览器下载（Blob + 临时 a 标签） */
function downloadFile(filename, content, mime) {
  var blob = new Blob([content], { type: mime || 'application/octet-stream' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}

/** 文件名时间戳：YYYYMMDD-HHmm */
function fileStamp() {
  var d = new Date();
  function p(n) { return n < 10 ? '0' + n : '' + n; }
  return '' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
}

/** 渲染到容器并附加进入动画 */
function mount(el, html) {
  el.innerHTML = html;
  el.className = 'view-enter';
  window.scrollTo(0, 0);
}

export { esc, fmtTime, toast, go, mount, downloadFile, fileStamp };
