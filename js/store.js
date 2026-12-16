/**
 * store.js —— 持久化封装（IndexedDB 主存储 + localStorage 兼容降级）
 *
 * 设计要点：
 * 1. 读取同步、写入异步：启动时把全部数据读入内存缓存，业务层（views.js）仍可用同步 API，
 *    无需改动调用方式；写入时先更新缓存，再异步落盘到 IndexedDB。
 * 2. 旧数据自动迁移：首次启动检测 localStorage 中 citywalk_ 前缀的旧数据，
 *    迁移到 IndexedDB 后清理旧键，用户无感知。
 * 3. 环境降级：浏览器不支持 / 禁用 IndexedDB（隐私模式等）时自动退回 localStorage，
 *    功能不缺失，仅容量受限。
 * 4. 存储异常（配额溢出等）通过 onError 订阅回调通知 UI，不影响主流程。
 * 5. 导出/导入：整份旅程数据可在设置页导出 JSON 备份、换设备后导入恢复。
 *
 * 数据结构（未变更，与 views.js / data.js 保持一致）：
 *   settings  : { llm: { providerId, baseUrl, apiKey, model } }
 *   onboarded : boolean
 *   visited   : { [cityId]: { visitedAt, doneSpots: [spotId], finished } }
 *   trip      : { cityId, currentIndex, startedAt } | null
 *   notes     : [{ id, cityId, spotId, text, img, color, x, y, rotate, polished, createdAt }]
 *   checkins  : ['YYYY-MM-DD', ...]  打卡日期集合（用于连续打卡统计）
 */
(function (global) {
  'use strict';

  var PREFIX = 'citywalk_';
  var DB_NAME = 'citywalk';
  var DB_VERSION = 1;
  var STORE_NAME = 'kv';
  /** 需要持久化的键（顺序即导出顺序） */
  var DATA_KEYS = ['settings', 'onboarded', 'visited', 'trip', 'notes', 'checkins'];
  var DEFAULT_SETTINGS = {
    llm: { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' }
  };

  /** 内存缓存：所有同步读取都来自这里 */
  var cache = {};
  var db = null;
  /** 'idb' = IndexedDB 模式；'local' = localStorage 降级模式 */
  var mode = 'idb';
  var errorHandlers = [];
  var readyResolve;
  var ready = new Promise(function (resolve) { readyResolve = resolve; });
  var initStarted = false;

  /** 生成简短唯一 id（时间戳 + 随机串） */
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* ================= IndexedDB 基础操作 ================= */

  function openDb() {
    return new Promise(function (resolve, reject) {
      if (!global.indexedDB) { reject(new Error('IDB_UNSUPPORTED')); return; }
      var req = global.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var d = req.result;
        if (!d.objectStoreNames.contains(STORE_NAME)) d.createObjectStore(STORE_NAME);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IDB_OPEN_FAILED')); };
      req.onblocked = function () { reject(new Error('IDB_BLOCKED')); };
    });
  }

  function idbGet(key) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_NAME, 'readonly');
      var req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IDB_GET_FAILED')); };
    });
  }

  function idbPut(key, value) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = function () { resolve(true); };
      tx.onerror = function () { reject(tx.error || new Error('IDB_PUT_FAILED')); };
      tx.onabort = function () { reject(tx.error || new Error('IDB_PUT_ABORTED')); };
    });
  }

  function idbDelete(key) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = function () { resolve(true); };
      tx.onerror = function () { reject(tx.error || new Error('IDB_DELETE_FAILED')); };
    });
  }

  function idbClear() {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = function () { resolve(true); };
      tx.onerror = function () { reject(tx.error || new Error('IDB_CLEAR_FAILED')); };
    });
  }

  /* ================= localStorage 兼容层 ================= */

  function readLegacy(key) {
    try {
      var raw = global.localStorage.getItem(PREFIX + key);
      return raw === null ? undefined : JSON.parse(raw);
    } catch (e) {
      return undefined;
    }
  }

  function writeLegacy(key, value) {
    global.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  }

  function removeLegacy(key) {
    try { global.localStorage.removeItem(PREFIX + key); } catch (e) { /* 忽略 */ }
  }

  /* ================= 错误通知 ================= */

  function notifyError(kind, err) {
    console.error('[CityWalk][Store] 存储异常(' + kind + ')', err);
    errorHandlers.forEach(function (fn) {
      try { fn(kind, err); } catch (e) { console.error('[CityWalk][Store] 错误回调执行失败', e); }
    });
  }

  /* ================= 读写 ================= */

  /** 同步读取：未命中缓存时返回 fallback */
  function read(key, fallback) {
    var v = cache[key];
    return v === undefined ? fallback : v;
  }

  /** 异步落盘（不阻塞调用方） */
  function persist(key, value) {
    if (mode === 'local') {
      try { writeLegacy(key, value); return Promise.resolve(true); }
      catch (e) { notifyError('localStorage', e); return Promise.resolve(false); }
    }
    return idbPut(key, value).catch(function (e) {
      notifyError('indexedDB', e);
      return false;
    });
  }

  /** 同步写入缓存 + 异步持久化；返回值表示缓存写入成功（用于兼容旧调用） */
  function write(key, value) {
    cache[key] = value;
    persist(key, value);
    return true;
  }

  function remove(key) {
    delete cache[key];
    if (mode === 'local') { removeLegacy(key); return Promise.resolve(true); }
    return idbDelete(key).catch(function (e) { notifyError('indexedDB', e); return false; });
  }

  /* ================= 启动与旧数据迁移 ================= */

  function loadFromLocal() {
    DATA_KEYS.forEach(function (k) {
      var v = readLegacy(k);
      if (v !== undefined) cache[k] = v;
    });
  }

  /** 把 localStorage 旧数据迁移进 IndexedDB，成功后清理旧键 */
  function migrateLegacy() {
    var migrated = 0;
    return DATA_KEYS.reduce(function (p, key) {
      return p.then(function () {
        return idbGet(key).then(function (existing) {
          if (existing !== undefined) return null; // 已有新数据，跳过
          var legacy = readLegacy(key);
          if (legacy === undefined) return null;
          return idbPut(key, legacy).then(function () {
            cache[key] = legacy;
            removeLegacy(key);
            migrated++;
          });
        });
      });
    }, Promise.resolve()).then(function () {
      if (migrated) {
        console.log('[CityWalk][Store] 旧 localStorage 数据已迁移至 IndexedDB，共 ' + migrated + ' 项');
        try { global.localStorage.setItem(PREFIX + 'migrated', '1'); } catch (e) { /* 忽略 */ }
      }
    });
  }

  function init() {
    if (initStarted) return ready;
    initStarted = true;
    openDb().then(function (database) {
      db = database;
      mode = 'idb';
      return migrateLegacy().then(function () {
        // 迁移后把 IndexedDB 全量读入缓存
        return Promise.all(DATA_KEYS.map(function (k) {
          return idbGet(k).then(function (v) {
            if (v !== undefined) cache[k] = v;
          });
        }));
      });
    }).catch(function (e) {
      mode = 'local';
      console.warn('[CityWalk][Store] IndexedDB 不可用，降级 localStorage:', e.message);
      loadFromLocal();
    }).then(function () {
      console.log('[CityWalk][Store] 存储就绪 mode=' + mode);
      readyResolve({ mode: mode });
    });
    return ready;
  }

  /* ================= 日期工具（连续打卡统计用） ================= */

  function todayKey(ts) {
    var d = new Date(ts == null ? Date.now() : ts);
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  global.AppStore = {
    /** 存储就绪 Promise：app.js 在路由前等待，保证首屏读到完整数据 */
    ready: ready,
    init: init,
    mode: function () { return mode; },
    /** 订阅存储异常（如配额溢出），返回取消订阅函数 */
    onError: function (fn) {
      errorHandlers.push(fn);
      return function () {
        var i = errorHandlers.indexOf(fn);
        if (i !== -1) errorHandlers.splice(i, 1);
      };
    },
    todayKey: todayKey,

    /* ---------- 大模型设置 ---------- */
    getSettings: function () { return read('settings', DEFAULT_SETTINGS); },
    saveSettings: function (s) { return write('settings', s); },

    /* ---------- 引导页是否已看过 ---------- */
    isOnboarded: function () { return read('onboarded', false); },
    markOnboarded: function () { return write('onboarded', true); },

    /* ---------- 游览记录：{ cityId: { visitedAt, doneSpots:[spotId], finished } } ---------- */
    getVisited: function () { return read('visited', {}); },
    getCityVisit: function (cityId) { return this.getVisited()[cityId] || null; },
    /** 记录某打卡点完成 */
    markSpotDone: function (cityId, spotId) {
      var visited = this.getVisited();
      if (!visited[cityId]) {
        visited[cityId] = { visitedAt: Date.now(), doneSpots: [], finished: false };
      }
      if (visited[cityId].doneSpots.indexOf(spotId) === -1) {
        visited[cityId].doneSpots.push(spotId);
      }
      var city = global.AppData.getCity(cityId);
      if (city && visited[cityId].doneSpots.length >= city.spots.length) {
        visited[cityId].finished = true;
      }
      write('visited', visited);
      this.recordCheckin();
      console.log('[CityWalk][Store] 打卡完成 city=' + cityId + ' spot=' + spotId);
    },
    /** 已游览城市 id 列表 */
    getVisitedCityIds: function () { return Object.keys(this.getVisited()); },

    /* ---------- 打卡日期：连续打卡天数统计 ---------- */
    getCheckins: function () { return read('checkins', []); },
    /** 记录今天有一次打卡（同日去重） */
    recordCheckin: function (ts) {
      var day = todayKey(ts);
      var list = this.getCheckins().slice();
      if (list.indexOf(day) === -1) {
        list.push(day);
        list.sort();
        write('checkins', list);
      }
      return list;
    },
    /**
     * 连续打卡天数：从今天（今天未打卡则从昨天）向前连续计数
     * 例：昨天与今天都有打卡 → 2；仅 3 天前有打卡 → 0
     */
    getStreak: function (nowTs) {
      var days = this.getCheckins();
      if (!days.length) return 0;
      var set = {};
      days.forEach(function (d) { set[d] = true; });
      var cursor = new Date(nowTs == null ? Date.now() : nowTs);
      if (!set[todayKey(cursor)]) cursor.setDate(cursor.getDate() - 1);
      var streak = 0;
      while (set[todayKey(cursor)]) {
        streak++;
        cursor.setDate(cursor.getDate() - 1);
      }
      return streak;
    },
    /** 汇总统计（足迹页与成就共用） */
    getStats: function () {
      var visited = this.getVisited();
      var ids = Object.keys(visited);
      var spots = 0, finishedCities = 0;
      ids.forEach(function (id) {
        var v = visited[id] || {};
        spots += (v.doneSpots || []).length;
        if (v.finished) finishedCities++;
      });
      return {
        cities: ids.length,
        spots: spots,
        notes: this.getNotes().length,
        finishedCities: finishedCities,
        checkinDays: this.getCheckins().length,
        streak: this.getStreak()
      };
    },

    /* ---------- 当前进行中的旅程：{ cityId, currentIndex, startedAt } ---------- */
    getTrip: function () { return read('trip', null); },
    saveTrip: function (trip) { return write('trip', trip); },
    clearTrip: function () { return remove('trip'); },

    /* ---------- 便签墙 ---------- */
    /** 便签结构: { id, cityId, spotId, text, img, color, x, y, rotate, polished, createdAt } */
    getNotes: function () { return read('notes', []); },
    addNote: function (note) {
      var notes = this.getNotes().slice();
      note.id = uid();
      note.createdAt = Date.now();
      notes.unshift(note);
      var ok = write('notes', notes);
      console.log('[CityWalk][Store] 新增便签 id=' + note.id + ' 写入缓存' + (ok ? '成功' : '失败'));
      return ok ? note : null;
    },
    updateNote: function (id, patch) {
      var notes = this.getNotes();
      var idx = notes.findIndex(function (n) { return n.id === id; });
      if (idx === -1) return false;
      for (var k in patch) notes[idx][k] = patch[k];
      return write('notes', notes);
    },
    deleteNote: function (id) {
      var notes = this.getNotes().filter(function (n) { return n.id !== id; });
      return write('notes', notes);
    },
    /** 某打卡点是否已有便签 */
    hasNoteForSpot: function (cityId, spotId) {
      return this.getNotes().some(function (n) {
        return n.cityId === cityId && n.spotId === spotId;
      });
    },

    /* ---------- 数据导出 / 导入（JSON） ---------- */
    /** 导出整份旅程数据（含版本号，便于后续格式升级） */
    exportData: function () {
      var defaults = { settings: DEFAULT_SETTINGS, onboarded: false, visited: {}, trip: null, notes: [], checkins: [] };
      var data = {};
      DATA_KEYS.forEach(function (k) {
        data[k] = cache[k] === undefined ? defaults[k] : cache[k];
      });
      return {
        app: 'city-walk',
        version: 1,
        exportedAt: new Date().toISOString(),
        data: data
      };
    },
    /**
     * 导入旅程数据（整体覆盖）
     * @param {Object|string} payload 导出文件内容
     * @returns {Promise<{ok:boolean, count:number}>}
     */
    importData: function (payload) {
      var obj = typeof payload === 'string' ? JSON.parse(payload) : payload; // JSON 解析异常向上抛出
      if (!obj || obj.app !== 'city-walk' || !obj.data || typeof obj.data !== 'object') {
        return Promise.reject(new Error('文件格式不正确，请选择「拾光漫步」导出的 JSON 备份'));
      }
      // 基础类型校验，避免导入脏数据导致渲染崩溃
      var data = obj.data;
      if (data.notes != null && !Array.isArray(data.notes)) return Promise.reject(new Error('便签数据格式不正确'));
      if (data.visited != null && typeof data.visited !== 'object') return Promise.reject(new Error('游览记录格式不正确'));
      if (data.settings != null && typeof data.settings !== 'object') return Promise.reject(new Error('设置数据格式不正确'));
      if (data.trip != null && typeof data.trip !== 'object') return Promise.reject(new Error('旅程数据格式不正确'));
      if (data.checkins != null && !Array.isArray(data.checkins)) return Promise.reject(new Error('打卡日期格式不正确'));

      var jobs = [];
      DATA_KEYS.forEach(function (k) {
        if (data[k] === undefined) return;
        if (data[k] === null) { jobs.push(remove(k)); return; } // null 表示该键无数据，清空
        cache[k] = data[k];
        jobs.push(persist(k, data[k]));
      });
      console.log('[CityWalk][Store] 导入数据完成，共 ' + jobs.length + ' 项');
      return Promise.all(jobs).then(function () { return { ok: true, count: jobs.length }; });
    },

    /* ---------- 数据管理 ---------- */
    /** 清空全部本地数据（含旧 localStorage 残留） */
    clearAll: function () {
      DATA_KEYS.forEach(function (k) { delete cache[k]; removeLegacy(k); });
      console.log('[CityWalk][Store] 已清空全部本地数据');
      if (mode === 'local') return Promise.resolve(true);
      return idbClear().catch(function (e) { notifyError('indexedDB', e); return false; });
    }
  };
})(window);
