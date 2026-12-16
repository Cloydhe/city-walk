/*
 * welcome.js —— 引导页
 */

import D from '../data.js';
import S from '../store.js';
import { esc, mount, go } from './shared.js';

/* ================= 1. 引导页 ================= */

function renderWelcome(el) {
  var lines = D.WELCOME_LINES.map(function (t) {
    return '<span class="line">' + esc(t) + '</span>';
  }).join('');

  mount(el, '' +
    '<div class="welcome-wrap">' +
    // 手绘太阳
    '<svg class="welcome-deco sun" width="90" height="90" viewBox="0 0 90 90">' +
    '<circle cx="45" cy="45" r="22" fill="#f2c14e" stroke="#4a4039" stroke-width="3"/>' +
    '<g stroke="#4a4039" stroke-width="3" stroke-linecap="round">' +
    '<line x1="45" y1="8" x2="45" y2="18"/><line x1="45" y1="72" x2="45" y2="82"/>' +
    '<line x1="8" y1="45" x2="18" y2="45"/><line x1="72" y1="45" x2="82" y2="45"/>' +
    '<line x1="19" y1="19" x2="26" y2="26"/><line x1="64" y1="64" x2="71" y2="71"/>' +
    '<line x1="19" y1="71" x2="26" y2="64"/><line x1="64" y1="26" x2="71" y2="19"/>' +
    '</g></svg>' +
    // 云朵两朵
    '<svg class="welcome-deco cloud1" width="110" height="60" viewBox="0 0 110 60">' +
    '<path d="M 20 45 q -12 -2 -10 -14 q 2 -11 14 -10 q 3 -12 18 -12 q 15 0 18 12 q 13 -2 15 9 q 2 12 -11 15 z" fill="#fffdf6" stroke="#4a4039" stroke-width="3"/>' +
    '</svg>' +
    '<svg class="welcome-deco cloud2" width="90" height="50" viewBox="0 0 110 60">' +
    '<path d="M 20 45 q -12 -2 -10 -14 q 2 -11 14 -10 q 3 -12 18 -12 q 15 0 18 12 q 13 -2 15 9 q 2 12 -11 15 z" fill="#fffdf6" stroke="#4a4039" stroke-width="3"/>' +
    '</svg>' +

    '<div class="welcome-lines">' + lines + '</div>' +
    '<p class="welcome-sub">回答三个小问题，让心情替你选一座城</p>' +
    '<div class="welcome-start"><button class="crayon-btn primary" id="btn-start">开始探索 →</button></div>' +

    // 脚印虚线小径
    '<svg class="welcome-path" width="300" height="60" viewBox="0 0 300 60">' +
    '<path d="M 10 45 Q 80 10 150 35 T 290 20" fill="none" stroke="#b9ac9c" stroke-width="3" stroke-dasharray="8 8" stroke-linecap="round"/>' +
    '<circle cx="10" cy="45" r="5" fill="#d94f3d"/>' +
    '<path d="M 282 15 l 10 5 l -10 5" fill="none" stroke="#d94f3d" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>' +
    '</div>');

  el.querySelector('#btn-start').addEventListener('click', function () {
    S.markOnboarded();
    console.log('[CityWalk] 完成引导，进入城市推荐');
    go('/recommend');
  });
}

export { renderWelcome };
