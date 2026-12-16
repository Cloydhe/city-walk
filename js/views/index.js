/*
 * views/index.js —— 视图聚合入口
 * 按页面拆分模块后统一挂载为 AppViews，路由只需关心 render 函数名
 */
import { renderWelcome } from './welcome.js';
import { renderRecommend } from './recommend.js';
import { renderQuiz } from './quiz.js';
import { renderResult } from './result.js';
import { renderSpot } from './spot.js';
import { renderNotes } from './notes.js';
import { renderFootprint } from './footprint.js';
import { renderSettings } from './settings.js';
import { toast } from './shared.js';

const AppViews = {
  renderWelcome: renderWelcome,
  renderRecommend: renderRecommend,
  renderQuiz: renderQuiz,
  renderResult: renderResult,
  renderSpot: renderSpot,
  renderNotes: renderNotes,
  renderFootprint: renderFootprint,
  renderSettings: renderSettings,
  toast: toast
};

export default AppViews;
