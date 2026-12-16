/*
 * quiz.js —— 五层关键词选择流程与提交推荐
 */

import D from '../data.js';
import L from '../llm.js';
import AppState from '../state.js';
import { esc, mount, go } from './shared.js';

/* ================= 3. 关键词选择流程 ================= */

function renderQuiz(el) {
  var st = AppState.quiz;
  if (!st) { st = AppState.quiz = { step: 0, answers: {} }; }
  var stepDef = D.QUIZ_STEPS[st.step];
  var total = D.QUIZ_STEPS.length;
  var picked = st.answers[stepDef.key];

  // 步骤指示器
  var progress = D.QUIZ_STEPS.map(function (s, i) {
    var cls = i < st.step ? 'done' : (i === st.step ? 'now' : '');
    var inner = i < st.step ? '✓' : (i + 1);
    return '<div class="pstep ' + cls + '">' + inner + '</div>' + (i < total - 1 ? '<div class="pline"></div>' : '');
  }).join('');

  var stickers = stepDef.options.map(function (opt) {
    return '<div class="keyword-sticker' + (picked === opt ? ' picked' : '') + '" data-opt="' + esc(opt) + '">' + esc(opt) + '</div>';
  }).join('');

  mount(el, '' +
    '<div class="quiz-progress">' + progress + '</div>' +
    '<h2 class="quiz-question">' + esc(stepDef.title) + '</h2>' +
    '<p class="quiz-tip">' + esc(stepDef.subtitle) + '</p>' +
    '<div class="keyword-zone">' + stickers + '</div>' +
    '<div class="quiz-actions">' +
    (st.step > 0 ? '<button class="crayon-btn ghost" id="btn-prev">← 上一步</button>' : '') +
    '<button class="crayon-btn primary" id="btn-next" disabled>' + (st.step === total - 1 ? '✦ 为我推荐城市' : '下一步 →') + '</button>' +
    '</div>');

  // 贴纸单选
  el.querySelectorAll('.keyword-sticker').forEach(function (stEl) {
    stEl.addEventListener('click', function () {
      st.answers[stepDef.key] = stEl.getAttribute('data-opt');
      el.querySelectorAll('.keyword-sticker').forEach(function (x) { x.classList.remove('picked'); });
      stEl.classList.add('picked');
      el.querySelector('#btn-next').disabled = false;
    });
  });

  var prevBtn = el.querySelector('#btn-prev');
  if (prevBtn) prevBtn.addEventListener('click', function () { st.step--; renderQuiz(el); });

  el.querySelector('#btn-next').addEventListener('click', function () {
    if (st.step < total - 1) {
      st.step++;
      renderQuiz(el);
    } else {
      submitQuiz(el, st.answers);
    }
  });
}

/** 提交关键词 → 大模型/本地推荐 */
function submitQuiz(el, answers) {
  console.log('[CityWalk] 提交关键词:', answers);
  mount(el, '' +
    '<div class="thinking-box">' +
    '<span class="pencil">✏️</span>' +
    '<p>正在对着地图翻找适合你的城市…</p>' +
    '</div>');

  L.recommendCity(answers).then(function (res) {
    console.log('[CityWalk] 推荐结果 city=' + res.cityId + ' source=' + res.source);
    AppState.result = { cityId: res.cityId, reason: res.reason, source: res.source };
    AppState.quiz = null; // 清空本次选择
    go('/recommend/result');
  });
}

export { renderQuiz };
