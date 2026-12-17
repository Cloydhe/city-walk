#!/usr/bin/env node
/**
 * tests/smoke.cjs —— 拾光漫步轻量冒烟测试
 *
 * 覆盖范围：
 * 1. 主流程：引导 → 五题 → 推荐 → 逐站打卡（含写便签）→ 足迹
 * 2. 存储：旧 localStorage 自动迁移到 IndexedDB、刷新持久化、JSON 导出/导入、非法导入拒绝
 * 3. 降级分支：LLM 超时（AbortController）/ 非 JSON 输出 / AI 违背硬约束 → 本地兜底
 * 4. 存储异常：IndexedDB 写入失败（模拟配额溢出）触发 onError；IndexedDB 不可用时降级 localStorage
 * 5. PWA：manifest、Service Worker 预缓存、离线重新加载并完成推荐流程
 * 6. 分享：足迹海报生成（1000x1400 PNG）、全国地图城市点位与标签排版
 * 7. 城市库：全国省级行政区覆盖、字段完整性、点位间距与推荐矩阵
 * 8. 推荐提交流程：五题提交必出城市、无 JS 报错/网络失败、旧 v3 缓存自动清理
 *
 * 运行：npm test
 * 依赖：Node 18+、Python 3（静态服务器）、本机 Chrome / Chromium
 * 可通过 CHROME_PATH 指定浏览器路径，通过 PORT 指定端口。
 */
'use strict';

const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 8099);
const BASE = `http://127.0.0.1:${PORT}/`;

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/opt/google/chrome/chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  const fs = require('fs');
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return p; } catch (e) { /* 忽略 */ }
  }
  throw new Error('未找到 Chrome/Chromium，请设置 CHROME_PATH 环境变量');
}

function waitForServer(url, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 15000);
  return new Promise((resolve, reject) => {
    (function poll() {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() > deadline) reject(new Error('静态服务器启动超时'));
        else setTimeout(poll, 200);
      });
    })();
  });
}

/** 每个用例独立的浏览器上下文，避免 localStorage / IndexedDB 相互污染 */
async function freshPage(browser, initScript) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  if (initScript) await page.evaluateOnNewDocument(initScript);
  return { context, page, errors };
}

function assert(cond, message) {
  if (!cond) throw new Error('断言失败：' + message);
}

/* ================= 用例 ================= */

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

test('主流程：引导 → 五题 → 推荐 → 逐站打卡 → 足迹', async (browser) => {
  const { context, page, errors } = await freshPage(browser);
  await page.goto(BASE, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#btn-start');
  await page.click('#btn-start');
  await page.waitForSelector('#btn-quiz');

  await page.click('#btn-quiz');
  await page.waitForSelector('.quiz-question');
  for (let i = 0; i < 5; i++) {
    const opts = await page.$$('.keyword-sticker');
    await opts[i % opts.length].click();
    await page.click('#btn-next');
    await new Promise((r) => setTimeout(r, 150));
  }

  await page.waitForSelector('.result-city-name', { timeout: 20000 });
  const city = await page.$eval('.result-city-name', (el) => el.textContent.trim());
  assert(city.length > 0, '推荐结果应展示城市名');
  const spotCount = await page.$$eval('.spot-row', (els) => els.length);
  assert(spotCount > 0, '推荐结果应包含打卡点');

  await page.click('#btn-begin-trip');
  await page.waitForSelector('#btn-done, #btn-note');
  for (let i = 0; i < spotCount; i++) {
    await page.waitForSelector('#btn-done, #btn-note');
    if (i === 1) {
      await page.click('#btn-done-note');
      await page.waitForSelector('#ne-text');
      await page.type('#ne-text', '第一次来，风很舒服');
      await page.click('#ne-save');
      await new Promise((r) => setTimeout(r, 400));
    } else {
      await page.click('#btn-done');
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  await page.waitForSelector('.achieve-grid', { timeout: 20000 });
  const stats = await page.evaluate(() => window.AppStore.getStats());
  assert(stats.cities === 1, '完成打卡后应有 1 座城市，实际 ' + stats.cities);
  assert(stats.spots === spotCount, '应完成 ' + spotCount + ' 个打卡点，实际 ' + stats.spots);
  assert(stats.finishedCities === 1, '走完全程的城市数应为 1');
  assert(stats.notes === 1, '应写入 1 张便签');

  // 便签墙能看到刚写的便签
  await page.goto(BASE + '#/notes', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.sticky-note');
  assert((await page.$$('.sticky-note')).length === 1, '便签墙应展示 1 张便签');

  assert(errors.length === 0, '页面不应有 JS 报错：' + errors.join(' | '));
  await context.close();
});

test('存储：旧数据迁移、刷新持久化、导出与导入', async (browser) => {
  const { context, page, errors } = await freshPage(browser, () => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('citywalk_onboarded', 'true');
    localStorage.setItem('citywalk_visited', JSON.stringify({
      chengdu: { visitedAt: 1700000000000, doneSpots: ['cd-panda'], finished: false }
    }));
    localStorage.setItem('citywalk_notes', JSON.stringify([
      { id: 'legacy1', cityId: 'chengdu', spotId: 'cd-panda', text: '旧版便签', img: '', color: '#fff3b8', x: 10, y: 10, rotate: '0', polished: false, createdAt: 1700000000000 }
    ]));
  });

  await page.goto(BASE, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.querySelector('.view-title'));
  const migrated = await page.evaluate(() => ({
    mode: window.AppStore.mode(),
    visited: Object.keys(window.AppStore.getVisited()),
    notes: window.AppStore.getNotes().map((n) => n.text),
    legacyKey: localStorage.getItem('citywalk_visited'),
    migratedFlag: localStorage.getItem('citywalk_migrated')
  }));
  assert(migrated.mode === 'idb', '应使用 IndexedDB 存储，实际 ' + migrated.mode);
  assert(migrated.visited.join(',') === 'chengdu', '旧游览记录应迁移成功');
  assert(migrated.notes[0] === '旧版便签', '旧便签应迁移成功');
  assert(migrated.legacyKey === null, '迁移后应清理 localStorage 旧键');
  assert(migrated.migratedFlag === '1', '应写入迁移完成标记');

  // 新增数据 → 刷新后仍在（IndexedDB 持久化）
  await page.evaluate(() => {
    window.AppStore.markSpotDone('chengdu', 'cd-kuanzhai');
    window.AppStore.addNote({ cityId: 'chengdu', spotId: 'cd-kuanzhai', text: '新版便签', img: '', color: '#ffd6d6', x: 20, y: 30, rotate: '1', polished: false });
  });
  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.querySelector('.view-title'));
  const persisted = await page.evaluate(() => ({
    done: window.AppStore.getCityVisit('chengdu').doneSpots,
    notes: window.AppStore.getNotes().map((n) => n.text)
  }));
  assert(persisted.done.indexOf('cd-kuanzhai') !== -1, '刷新后打卡记录应保留');
  assert(persisted.notes.indexOf('新版便签') !== -1, '刷新后便签应保留');

  // 导出 → 修改 → 导入往返
  const imported = await page.evaluate(async () => {
    const dump = window.AppStore.exportData();
    dump.data.notes = [];
    await window.AppStore.importData(dump);
    return { notes: window.AppStore.getNotes().length, keys: Object.keys(dump.data) };
  });
  assert(imported.notes === 0, '导入后便签应被覆盖为空');
  assert(imported.keys.length === 6, '导出应包含 6 个数据键');

  const rejected = await page.evaluate(async () => {
    try { await window.AppStore.importData({ foo: 1 }); return 'NOT_REJECTED'; }
    catch (e) { return e.message; }
  });
  assert(rejected !== 'NOT_REJECTED', '非法备份应被拒绝');

  assert(errors.length === 0, '页面不应有 JS 报错：' + errors.join(' | '));
  await context.close();
});

test('降级：LLM 超时 / 非 JSON 输出 / 违背硬约束均回退本地内容', async (browser) => {
  // 1) 超时：把 15s 超时压缩为 50ms，fetch 永不返回并响应 abort
  const { context, page, errors } = await freshPage(browser, () => {
    const rawTimeout = window.setTimeout;
    window.setTimeout = function (fn, ms) {
      return rawTimeout(fn, ms === 15000 ? 50 : ms);
    };
    window.fetch = function (url, opts) {
      return new Promise((resolve, reject) => {
        if (opts && opts.signal) {
          opts.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }
      });
    };
  });
  await page.goto(BASE, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => window.AppStore && document.querySelector('.welcome-wrap, .view-title'));
  const timeoutResult = await page.evaluate(async () => {
    window.AppStore.saveSettings({ llm: { baseUrl: 'https://mock.local/v1', apiKey: 'test-key', model: 'mock-model' } });
    const res = await window.AppLLM.recommendCity({
      mood: '想慢下来', region: '南方暖阳', terrain: '大海边', feature: '文艺小清新', activity: '发呆放空'
    });
    const city = window.AppData.getCity(res.cityId);
    return { source: res.source, cityId: res.cityId, tags: city ? city.tags : [] };
  });
  assert(timeoutResult.source === 'local', 'LLM 超时应回退本地推荐，实际 ' + timeoutResult.source);
  assert(timeoutResult.tags.indexOf('南方暖阳') !== -1, '本地兜底结果仍应满足硬约束（南方）');
  assert(errors.length === 0, '超时降级不应抛出未捕获错误：' + errors.join(' | '));
  await context.close();

  // 2) 非 JSON 输出：接口返回 200 但内容是纯文本 → 解析失败回退预设
  const second = await freshPage(browser, () => {
    window.fetch = function () {
      return Promise.resolve(new Response(JSON.stringify({
        choices: [{ message: { content: '抱歉，我暂时无法以 JSON 回复。' } }]
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    };
  });
  const page2 = second.page;
  await page2.goto(BASE, { waitUntil: 'networkidle2' });
  await page2.waitForFunction(() => window.AppStore);
  const nonJson = await page2.evaluate(async () => {
    window.AppStore.saveSettings({ llm: { baseUrl: 'https://mock.local/v1', apiKey: 'k', model: 'm' } });
    const spot = window.AppData.getSpot('chengdu', 'cd-panda');
    const guide = await window.AppLLM.spotGuide('成都', spot);
    const brief = await window.AppLLM.cityBrief(window.AppData.getCity('chengdu'));
    return { guideSource: guide.source, intro: guide.intro, briefSource: brief.source };
  });
  assert(nonJson.guideSource === 'local', '非 JSON 输出应回退内置指南');
  assert(typeof nonJson.intro === 'string' && nonJson.intro.length > 0, '回退指南应有内容');
  assert(nonJson.briefSource === 'local', '非 JSON 输出应回退内置路线建议');
  await second.context.close();

  // 3) AI 返回合法 JSON 但违背硬约束：南方+海边却推荐北京 → 本地兜底
  const third = await freshPage(browser, () => {
    window.fetch = function () {
      return Promise.resolve(new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ cityId: 'beijing', reason: '去北京看海（错误示例）' }) } }]
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    };
  });
  const page3 = third.page;
  await page3.goto(BASE, { waitUntil: 'networkidle2' });
  await page3.waitForFunction(() => window.AppStore);
  const hard = await page3.evaluate(async () => {
    window.AppStore.saveSettings({ llm: { baseUrl: 'https://mock.local/v1', apiKey: 'k', model: 'm' } });
    const res = await window.AppLLM.recommendCity({ region: '南方暖阳', terrain: '大海边' });
    const city = window.AppData.getCity(res.cityId);
    return { source: res.source, cityId: res.cityId, tags: city.tags };
  });
  assert(hard.source === 'local', 'AI 违背硬约束时应回退本地推荐');
  assert(hard.cityId !== 'beijing', '不应采纳违背硬约束的北京推荐');
  assert(hard.tags.indexOf('南方暖阳') !== -1 && hard.tags.indexOf('大海边') !== -1,
    '回退结果应同时满足南方与海边硬约束');
  await third.context.close();
});

test('异常：IndexedDB 写入失败触发 onError，IndexedDB 不可用时降级 localStorage', async (browser) => {
  // 1) 模拟配额溢出：让 IndexedDB 的 put 抛错
  const first = await freshPage(browser);
  await first.page.goto(BASE, { waitUntil: 'networkidle2' });
  await first.page.waitForFunction(() => window.AppStore && window.AppStore.mode() === 'idb');
  const quota = await first.page.evaluate(() => new Promise((resolve) => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    };
    const timer = setTimeout(() => resolve('TIMEOUT'), 4000);
    window.AppStore.onError(function (kind) {
      clearTimeout(timer);
      IDBObjectStore.prototype.put = original;
      resolve(kind);
    });
    window.AppStore.addNote({ cityId: 'chengdu', spotId: 'cd-panda', text: '配额溢出测试', img: '', color: '#fff3b8', x: 1, y: 1, rotate: '0', polished: false });
  }));
  assert(quota === 'indexedDB', '写入失败应触发 indexedDB 类型错误通知，实际 ' + quota);
  await first.context.close();

  // 2) 禁用 IndexedDB → 降级 localStorage，刷新后数据仍在
  const second = await freshPage(browser, () => {
    Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });
  });
  await second.page.goto(BASE, { waitUntil: 'networkidle2' });
  await second.page.waitForFunction(() => window.AppStore && document.querySelector('.welcome-wrap, .view-title'));
  const mode = await second.page.evaluate(() => window.AppStore.mode());
  assert(mode === 'local', 'IndexedDB 不可用时应降级 localStorage，实际 ' + mode);
  await second.page.evaluate(() => {
    window.AppStore.addNote({ cityId: 'chengdu', spotId: 'cd-panda', text: '降级便签', img: '', color: '#fff3b8', x: 1, y: 1, rotate: '0', polished: false });
  });
  await second.page.reload({ waitUntil: 'networkidle2' });
  await second.page.waitForFunction(() => window.AppStore && window.AppStore.mode() === 'local');
  const legacyNote = await second.page.evaluate(() => window.AppStore.getNotes().map((n) => n.text));
  assert(legacyNote.indexOf('降级便签') !== -1, '降级模式下便签应写入 localStorage 并保留');
  await second.context.close();
});

test('PWA：manifest、Service Worker 预缓存与离线可用', async (browser) => {
  const { context, page, errors } = await freshPage(browser);
  await page.goto(BASE, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.querySelector('.welcome-wrap, .view-title'));

  const manifest = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]');
    const resp = await fetch(link.href);
    const data = await resp.json();
    return { status: resp.status, name: data.name, icons: data.icons.length, display: data.display };
  });
  assert(manifest.status === 200, 'manifest 应可访问');
  assert(manifest.icons >= 3, 'manifest 应包含 192/512/maskable 图标');
  assert(manifest.display === 'standalone', 'manifest 应为独立窗口模式');

  const sw = await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    // 等待控制权，确保刷新时走缓存
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
        setTimeout(resolve, 3000);
      });
    }
    const cacheNames = await caches.keys();
    const coreName = cacheNames.filter((k) => k.indexOf('citywalk-core-') === 0)[0];
    const cache = await caches.open(coreName);
    const keys = (await cache.keys()).map((r) => new URL(r.url).pathname);
    return { controller: !!navigator.serviceWorker.controller, keys: keys };
  });
  assert(sw.controller, '页面应被 Service Worker 接管');
  assert(sw.keys.indexOf('/js/app.js') !== -1, '应预缓存入口脚本');
  assert(sw.keys.indexOf('/js/views/footprint.js') !== -1, '应预缓存拆分后的视图模块');

  await page.setOfflineMode(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('.welcome-wrap, .view-title'), { timeout: 20000 });
  if (await page.$('#btn-start')) {
    await page.click('#btn-start');
    await page.waitForSelector('#btn-quiz');
  }
  await page.click('#btn-quiz');
  await page.waitForSelector('.quiz-question');
  for (let i = 0; i < 5; i++) {
    await page.click('.keyword-sticker');
    await page.click('#btn-next');
    await new Promise((r) => setTimeout(r, 150));
  }
  await page.waitForSelector('.result-city-name', { timeout: 20000 });
  assert(errors.length === 0, '离线流程不应有 JS 报错：' + errors.join(' | '));
  await context.close();
});

test('分享：足迹海报生成 1000x1400 PNG', async (browser) => {
  const { context, page, errors } = await freshPage(browser, () => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('citywalk_onboarded', 'true');
    localStorage.setItem('citywalk_visited', JSON.stringify({
      chengdu: { visitedAt: Date.now(), doneSpots: ['cd-panda', 'cd-kuanzhai'], finished: false }
    }));
  });
  await page.goto(BASE + '#/footprint', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.achieve-grid');
  const achievementCount = await page.$$eval('.achieve-card', (els) => els.length);
  assert(achievementCount === 10, '应展示 10 枚成就，实际 ' + achievementCount);

  // 中国全景入口：按钮文案、无障碍描述与切换后的状态
  const toggleEntry = await page.$eval('#btn-toggle-map', (el) => ({
    text: el.textContent.trim(),
    label: el.getAttribute('aria-label'),
    title: el.getAttribute('title')
  }));
  assert(toggleEntry.text.indexOf('中国全景') !== -1, '入口按钮应显示「中国全景」，实际 ' + toggleEntry.text);
  assert((toggleEntry.label || '').indexOf('中国全景') !== -1, '入口按钮 aria-label 应包含「中国全景」');
  assert((toggleEntry.title || '').indexOf('中国全景') !== -1, '入口按钮 title 应包含「中国全景」');

  // 中国全景：所有城市都应有可点击点位，且绝大多数城市能放下不重叠的文字标签
  await page.click('#btn-toggle-map');
  await page.waitForSelector('.china-map');
  const toggleBack = await page.$eval('#btn-toggle-map', (el) => ({
    text: el.textContent.trim(),
    label: el.getAttribute('aria-label')
  }));
  assert(toggleBack.text.indexOf('看城市路线') !== -1, '切换后按钮应变为「看城市路线」');
  assert((toggleBack.label || '').indexOf('城市路线') !== -1, '切换后 aria-label 应同步更新');
  const mapCaption = await page.$eval('.map-caption', (el) => el.textContent);
  assert(mapCaption.indexOf('中国全景') !== -1, '地图说明应使用「中国全景」，实际 ' + mapCaption);
  const mapInfo = await page.evaluate(() => ({
    cities: window.AppData.CITIES.length,
    dots: document.querySelectorAll('.map-city').length,
    labels: document.querySelectorAll('.map-city-label').length
  }));
  assert(mapInfo.dots === mapInfo.cities, '中国全景应渲染全部城市点位，实际 ' + mapInfo.dots + '/' + mapInfo.cities);
  assert(mapInfo.labels >= Math.ceil(mapInfo.cities * 0.85),
    '至少 85% 城市应显示文字标签，实际 ' + mapInfo.labels + '/' + mapInfo.cities);

  await page.click('#btn-poster');
  await page.waitForSelector('.poster-img', { timeout: 20000 });
  const poster = await page.evaluate(() => {
    const img = document.querySelector('.poster-img');
    return { w: img.naturalWidth, h: img.naturalHeight, isPng: img.src.indexOf('data:image/png') === 0 };
  });
  assert(poster.w === 1000 && poster.h === 1400, '海报尺寸应为 1000x1400，实际 ' + poster.w + 'x' + poster.h);
  assert(poster.isPng, '海报应为 PNG dataURL');
  assert(errors.length === 0, '海报生成不应有 JS 报错：' + errors.join(' | '));
  await context.close();
});

/* ================= 城市库与推荐矩阵 ================= */

test('城市库：全国省级覆盖、数据完整、点位间距与地图标签不重叠', async () => {
  const { pathToFileURL } = require('url');
  const data = await import(pathToFileURL(path.join(ROOT, 'js/data.js')).href);
  const map = await import(pathToFileURL(path.join(ROOT, 'js/map.js')).href);
  const { CITIES, QUIZ_STEPS } = data;

  // 34 个省级行政区各取一座代表城市，确保全国覆盖
  const PROVINCES = {
    北京: 'beijing', 天津: 'tianjin', 河北: 'shijiazhuang', 山西: 'taiyuan', 内蒙古: 'huhehaote',
    辽宁: 'shenyang', 吉林: 'changchun', 黑龙江: 'haerbin', 上海: 'shanghai', 江苏: 'nanjing',
    浙江: 'hangzhou', 安徽: 'hefei', 福建: 'xiamen', 江西: 'nanchang', 山东: 'qingdao',
    河南: 'zhengzhou', 湖北: 'wuhan', 湖南: 'changsha', 广东: 'guangzhou', 广西: 'guilin',
    海南: 'sanya', 重庆: 'chongqing', 四川: 'chengdu', 贵州: 'guiyang', 云南: 'dali',
    西藏: 'lasa', 陕西: 'xian', 甘肃: 'lanzhou', 青海: 'xining', 宁夏: 'yinchuan',
    新疆: 'wulumuqi', 香港: 'xianggang', 澳门: 'aomen', 台湾: 'taibei'
  };
  Object.keys(PROVINCES).forEach((p) => {
    assert(data.default.getCity(PROVINCES[p]), '省级行政区「' + p + '」缺少代表城市');
  });
  assert(Object.keys(PROVINCES).length === 34, '省级行政区清单应为 34 个');

  assert(CITIES.length >= 80, '城市库应扩充到 80 座以上，实际 ' + CITIES.length);
  const allowedTags = new Set(QUIZ_STEPS.reduce((acc, s) => acc.concat(s.options), []));
  const cityIds = new Set();
  const spotIds = new Set();
  const names = new Set();
  CITIES.forEach((c) => {
    assert(!cityIds.has(c.id), '城市 id 重复：' + c.id);
    cityIds.add(c.id);
    assert(!names.has(c.name), '城市名重复：' + c.name);
    names.add(c.name);
    ['name', 'slogan', 'color', 'desc'].forEach((k) => assert(c[k], c.id + ' 缺少 ' + k));
    assert(c.spots.length >= 3, c.id + ' 打卡点少于 3 个');
    assert(c.mapX > 0 && c.mapX < 800 && c.mapY > 0 && c.mapY < 640, c.id + ' 全国坐标越界');
    c.tags.forEach((t) => assert(allowedTags.has(t), c.id + ' 含非法关键词：' + t));
    assert(c.tags.indexOf('南方暖阳') !== -1 || c.tags.indexOf('北方辽阔') !== -1, c.id + ' 缺少南北标签');
    assert(['大海边', '湖泊河流', '高山峡谷', '草原旷野', '平原古城'].some((t) => c.tags.indexOf(t) !== -1),
      c.id + ' 缺少地貌标签');
    c.spots.forEach((s) => {
      assert(!spotIds.has(s.id), '打卡点 id 重复：' + s.id);
      spotIds.add(s.id);
      ['name', 'short', 'intro', 'tips', 'transport', 'extra'].forEach((k) => assert(s[k], s.id + ' 缺少 ' + k));
      assert(s.mapX > 0 && s.mapX < 420 && s.mapY > 0 && s.mapY < 320, s.id + ' 城市地图坐标越界');
    });
  });
  assert(spotIds.size >= 300, '打卡点总数应在 300 个以上，实际 ' + spotIds.size);

  // 全国点位之间保持可见间距，避免两个城市圆点粘连
  for (let i = 0; i < CITIES.length; i++) {
    for (let j = i + 1; j < CITIES.length; j++) {
      const a = CITIES[i], b = CITIES[j];
      const d = Math.hypot(a.mapX - b.mapX, a.mapY - b.mapY);
      assert(d >= 12, a.name + ' 与 ' + b.name + ' 点位过近：' + d.toFixed(1) + 'px');
    }
  }

  // 地图标签：逐行解析输出，独立校验包围盒不与画布/彼此重叠
  const svg = map.default.renderChinaMap(CITIES, ['chengdu', 'beijing']);
  const labelRe = /<text x="([\d.]+)" y="([\d.]+)" text-anchor="(\w+)" class="map-city-label[^"]*">([^<]+)<\/text>/g;
  const rects = [];
  let m;
  while ((m = labelRe.exec(svg))) {
    const x = Number(m[1]), y = Number(m[2]), anchor = m[3], name = m[4];
    const w = name.length * 11, h = 11;
    const left = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x;
    const rect = { x: left, y: y - h, w: w, h: h, name };
    assert(rect.x >= 0 && rect.x + rect.w <= 800 && rect.y >= 0 && rect.y + rect.h <= 640,
      '标签超出画布：' + name);
    rects.push(rect);
  }
  assert(rects.length >= Math.ceil(CITIES.length * 0.85),
    '至少 85% 城市应有文字标签，实际 ' + rects.length + '/' + CITIES.length);
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i], b = rects[j];
      const overlap = !(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y);
      assert(!overlap, '地图标签重叠：' + a.name + ' / ' + b.name);
    }
  }
  assert((svg.match(/data-city="/g) || []).length === CITIES.length, '全国地图应输出全部城市点位');
});

test('推荐：15 种硬约束组合均满足地理条件且结果分散', async (browser) => {
  const { context, page, errors } = await freshPage(browser);
  await page.goto(BASE, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => window.AppData && window.AppLLM);
  const result = await page.evaluate(async () => {
    const regions = ['南方暖阳', '北方辽阔', '都可以'];
    const terrains = ['大海边', '湖泊河流', '高山峡谷', '草原旷野', '平原古城'];
    const rows = [];
    const t0 = performance.now();
    for (const region of regions) {
      for (const terrain of terrains) {
        const res = await window.AppLLM.recommendCity({
          mood: '想慢下来', region: region, terrain: terrain, feature: '地道美食', activity: '逛吃逛吃'
        });
        const city = window.AppData.getCity(res.cityId);
        rows.push({ region: region, terrain: terrain, id: res.cityId, tags: city.tags, source: res.source });
      }
    }
    return { rows: rows, cost: performance.now() - t0, total: window.AppData.CITIES.length };
  });
  result.rows.forEach((r) => {
    assert(r.source === 'local', '未配置大模型时应走本地推荐');
    assert(r.tags.indexOf(r.terrain) !== -1, r.region + '+' + r.terrain + ' 推荐结果缺少地貌标签');
    if (r.region !== '都可以') {
      assert(r.tags.indexOf(r.region) !== -1, r.region + '+' + r.terrain + ' 推荐结果违背南北约束');
    }
  });
  const distinct = new Set(result.rows.map((r) => r.id)).size;
  assert(distinct >= 7, '15 种硬约束组合应推荐出至少 7 座不同城市，实际 ' + distinct);
  assert(result.cost < 1500, '15 次本地推荐耗时应低于 1.5s，实际 ' + Math.round(result.cost) + 'ms');
  assert(errors.length === 0, '推荐矩阵不应有 JS 报错：' + errors.join(' | '));
  await context.close();
});

/* ================= 推荐提交流程与缓存 ================= */

test('推荐流程与缓存：五题提交必出城市，旧 v3 缓存被清理', async (browser) => {
  const { context, page, errors } = await freshPage(browser);
  const badResponses = [];
  page.on('response', (r) => { if (r.status() >= 400) badResponses.push(r.status() + ' ' + r.url()); });
  page.on('requestfailed', (r) => badResponses.push('FAILED ' + r.url()));

  // 先在同源静态资源页（尚未注册 SW）预置一份 v3 遗留缓存，模拟旧版本残留
  const boot = await context.newPage();
  await boot.goto(BASE + 'manifest.webmanifest', { waitUntil: 'domcontentloaded' });
  await boot.evaluate(async () => {
    const c = await caches.open('citywalk-core-v3');
    await c.put('/js/data.js', new Response('window.__OLD_CACHE__ = true;', {
      headers: { 'Content-Type': 'application/javascript' }
    }));
  });
  await boot.close();

  // 完整走一遍：欢迎 → 开始 → 五题 → 提交 → 推荐结果
  await page.goto(BASE + '#/welcome', { waitUntil: 'networkidle2' });
  await page.waitForSelector('#btn-start');
  await page.click('#btn-start');
  await page.waitForSelector('#btn-quiz');
  await page.click('#btn-quiz');
  await page.waitForSelector('.quiz-question');
  for (let i = 0; i < 5; i++) {
    const opts = await page.$$('.keyword-sticker');
    await opts[i % opts.length].click();
    await page.click('#btn-next');
    await new Promise((r) => setTimeout(r, 120));
  }
  await page.waitForSelector('.result-city-name', { timeout: 15000 });
  const result = await page.evaluate(() => ({
    hash: location.hash,
    city: (document.querySelector('.result-city-name') || {}).textContent || '',
    spots: document.querySelectorAll('.spot-row').length,
    cities: window.AppData.CITIES.length,
    oldCacheLoaded: window.__OLD_CACHE__ === true
  }));
  assert(result.hash.indexOf('/recommend/result') !== -1, '提交后应跳转推荐结果页，实际 ' + result.hash);
  assert(result.city.trim().length > 0, '提交五题后必须出现推荐城市');
  assert(result.spots >= 3, '推荐结果应展示打卡点列表，实际 ' + result.spots);
  assert(result.cities === 83, '当前应加载 83 城城市库，实际 ' + result.cities);
  assert(result.oldCacheLoaded === false, '不应加载旧缓存中的 data.js');
  assert(errors.length === 0, '提交流程不应有 JS 报错：' + errors.join(' | '));
  assert(badResponses.length === 0, '提交流程不应有网络失败：' + badResponses.join(' | '));

  // Service Worker 升级到 v4 后应清理旧缓存，并缓存最新 83 城数据
  const cacheInfo = await page.evaluate(async () => {
    for (let i = 0; i < 50; i++) {
      const keys = await caches.keys();
      const core = keys.filter((k) => k.indexOf('citywalk-core-') === 0);
      if (core.length) {
        const c = await caches.open(core[0]);
        const r = await c.match('/js/data.js');
        const t = r ? await r.text() : '';
        if (t.indexOf("name: '萍乡'") !== -1) {
          return { keys: keys, core: core[0], dataCities: (t.match(/spots: \[/g) || []).length };
        }
      }
      await new Promise((res) => setTimeout(res, 200));
    }
    return { keys: await caches.keys(), core: null, dataCities: -1 };
  });
  assert(cacheInfo.core && cacheInfo.core.indexOf('v4') !== -1, 'Service Worker 应升级到 v4，实际 ' + cacheInfo.core);
  assert(cacheInfo.dataCities === 83, 'v4 缓存中的 data.js 应为 83 城，实际 ' + cacheInfo.dataCities);
  assert(cacheInfo.keys.every((k) => k.indexOf('v3') === -1), '旧版 v3 缓存应被清理，实际 ' + cacheInfo.keys.join(','));

  // 模拟推荐接口彻底失败（同步抛错），流程也必须给出本地兜底城市而不是卡住
  await page.click('#btn-repick');
  await page.waitForSelector('.quiz-question');
  await page.evaluate(() => {
    window.AppLLM.recommendCity = function () { throw new Error('SIMULATED_RECOMMEND_FAIL'); };
  });
  for (let i = 0; i < 5; i++) {
    const opts = await page.$$('.keyword-sticker');
    await opts[i % opts.length].click();
    await page.click('#btn-next');
    await new Promise((r) => setTimeout(r, 100));
  }
  await page.waitForSelector('.result-city-name', { timeout: 10000 });
  const fallbackCity = await page.evaluate(() => ({
    city: (document.querySelector('.result-city-name') || {}).textContent || '',
    thinking: !!document.querySelector('.thinking-box')
  }));
  assert(fallbackCity.city.trim().length > 0, '推荐接口失败时也应展示兜底城市');
  assert(fallbackCity.thinking === false, '推荐接口失败后不应停留在加载态');
  await context.close();
});

/* ================= 执行器 ================= */

(async () => {
  let server;
  let browser;
  let failed = 0;
  const started = Date.now();

  try {
    console.log('启动静态服务器：' + BASE);
    server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], {
      cwd: ROOT,
      stdio: 'ignore'
    });
    await waitForServer(BASE);

    console.log('启动浏览器：' + findChrome());
    browser = await puppeteer.launch({
      executablePath: findChrome(),
      headless: 'new',
      args: ['--no-sandbox', '--disable-dev-shm-usage']
    });

    for (const t of tests) {
      const t0 = Date.now();
      try {
        await t.fn(browser);
        console.log('  ✓ ' + t.name + ' (' + (Date.now() - t0) + 'ms)');
      } catch (e) {
        failed++;
        console.error('  ✗ ' + t.name + '\n    ' + (e && e.message));
        console.error(e && e.stack ? String(e.stack).split('\n').slice(1, 4).join('\n') : '');
      }
    }
  } catch (e) {
    failed++;
    console.error('运行环境准备失败：', e);
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) server.kill();
  }

  const total = tests.length;
  console.log('\n结果：' + (total - failed) + '/' + total + ' 通过，耗时 ' + Math.round((Date.now() - started) / 1000) + 's');
  process.exit(failed ? 1 : 0);
})();
