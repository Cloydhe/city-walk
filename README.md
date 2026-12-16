# 拾光漫步

## 项目背景

本作品诞生于 **Trae Friends「代码盲盒」挑战活动**：活动以盲盒形式随机抽取两组关键词，创作者选定其中一组作为命题完成开发。

本次抽到的两组关键词：

| 组别 | 关键词 | 结果 |
| --- | --- | --- |
| 第 01 轮 | 天气 × 预演器 × 涂鸦手绘风 | 未选用 |
| 第 02 轮 | **城市散步 × 复盘面板 × 便签墙风** | ✅ 选用 |

选定「城市散步 × 复盘面板 × 便签墙风」后，将三个关键词分别落为产品三大核心功能：**城市推荐**（散步目的地）、**便签墙**（打卡文案与照片的软木墙）、**足迹**（游览记录的复盘面板），整体视觉采用便签墙风格的蜡笔手绘风。

一款蜡笔手绘风的旅行打卡 Web 应用：回答五个心情小问题，让 AI（或内置逻辑）为你选一座城市，沿着规划好的路线逐个打卡，把照片和心情贴上软木便签墙，最后在足迹地图里回看走过的每一条线。

## 功能总览

| 模块 | 说明 |
| --- | --- |
| 引导页 | 首次进入展示引导词与「开始探索」按钮 |
| 城市推荐 | 五层关键词（心情 → 南北气候 → 地貌 → 地方特色 → 玩法）递进选择，大模型/本地规则匹配城市；下方为城市图鉴（纯展示）：已游览城市盖「已打卡」印章，附「看足迹 →」入口 |
| 打卡流程 | 展示推荐城市热门打卡点与顺路路线（大模型可生成路线建议）；每个打卡点提供介绍、注意事项、交通建议、私藏建议（支持 AI 实时生成） |
| 便签墙 | 软木板风格，便签支持文字 + 图片（自动压缩）、6 色蜡笔纸、自由拖动摆放、AI 润色（可撤销）；新便签自动找空位避免覆盖；支持按城市 / 类型（含照片/纯文字）筛选，筛选时便签以 FLIP 动画重排为紧凑网格 |
| 足迹 | 城市视图：手绘城市地图 + 打卡点连线（完成打勾）；全国大盘：按经纬度映射的手绘中国轮廓，红点标记已游览城市；顶部统计含城市数 / 打卡景点 / 便签 / 连续打卡天数，下方为打卡成就墙；支持一键生成并下载手绘风足迹海报 |
| 设置 | 预设 DeepSeek / 通义千问 Qwen / 智谱 GLM 标准接口与旗下模型，选中后只需填 API Key；支持自定义 OpenAI 兼容服务；连接测试；数据清空 |

## 大模型说明

- 「设置」页预设 DeepSeek（`deepseek-chat` 等）、通义千问 Qwen（`qwen-plus` 等）、智谱 GLM（`glm-4-flash` 等）标准接口，选择服务商后只需填写 API Key；也支持自定义任意兼容 OpenAI `/chat/completions` 的服务
- **未配置时所有功能自动使用内置预设内容**，演示不依赖外部 API
- AI 驱动场景：城市推荐理由、城市路线建议、打卡点游玩指南、便签文案润色
- 所有 AI 调用带 15s 超时与异常降级，失败自动回落预设内容

## 技术栈

- 纯静态前端：HTML5 + CSS3 + 原生 JavaScript（ES Modules，无构建、无框架依赖）
- 手绘地图：内联 SVG + feTurbulence 滤镜模拟蜡笔笔触
- 数据存储：IndexedDB（主存储，容量按浏览器配额） + localStorage 兼容降级；旧版 `citywalk_` 前缀数据首次启动自动迁移；支持整份旅程数据导出 / 导入 JSON
- PWA：`manifest.webmanifest` + Service Worker 预缓存应用外壳，可安装到桌面 / 主屏幕，断网后仍可完整走完推荐与打卡流程
- 字体：Google Fonts 中文手写体（Ma Shan Zheng / Zhi Mang Xing）异步加载，`css/fonts.css` 提供本机手写字体与系统字体双重回退，离线可用

## 目录结构

```
city-walk/
├── index.html          # 页面骨架与脚本入口（含 PWA / 字体引用）
├── manifest.webmanifest# PWA 清单（名称、图标、主题色、启动方式）
├── service-worker.js   # 离线缓存（应用外壳预缓存 + 导航回退 + 字体运行时缓存）
├── icons/              # 应用图标（192 / 512 / maskable，由 icon.svg 生成）
├── tests/smoke.cjs     # 轻量冒烟测试（主流程 + 降级分支 + PWA + 海报）
├── css/
│   ├── style.css       # 蜡笔画风全局样式
│   └── fonts.css       # 字体本机回退（离线时保持手写气质）
└── js/
    ├── data.js         # 关键词题库 + 12 城市库（含打卡点预设文案，AI 兜底）+ 成就定义
    ├── store.js        # 持久化封装（IndexedDB + localStorage 降级 + 旧数据迁移 + 导入导出）
    ├── state.js        # 全局内存态（选择进度 / 推荐结果 / 足迹浏览状态）
    ├── llm.js          # 大模型调用封装（超时控制 + JSON 容错 + 预设降级）
    ├── map.js          # 全国/城市手绘地图 SVG 渲染
    ├── views/          # 视图层按页面拆分
    │   ├── index.js    # 聚合为 AppViews（供路由使用）
    │   ├── shared.js   # esc / 时间格式化 / toast / 跳转 / 下载等公共工具
    │   ├── welcome.js  # 引导页
    │   ├── recommend.js# 城市推荐与图鉴
    │   ├── quiz.js     # 五层关键词流程
    │   ├── result.js   # 推荐结果页
    │   ├── spot.js     # 打卡点详情
    │   ├── note-editor.js # 便签编辑器弹层
    │   ├── notes.js    # 便签墙（拖动 / 筛选）
    │   ├── footprint.js# 足迹、成就与海报
    │   └── settings.js # 设置与数据管理
    └── app.js          # ES Module 入口：hash 路由、存储初始化、Service Worker 注册
```

> 脚本入口只有 `index.html` 中的 `<script type="module" src="js/app.js">`，模块间依赖顺序由 `import` 关系保证。

## 本地部署

本项目为纯静态前端（无后端、无构建步骤），任选以下一种方式启动本地服务即可：

### 方式一：Python（推荐，macOS/Linux 自带）

```bash
cd city-walk
python3 -m http.server 8080
# 浏览器访问 http://localhost:8080
# 停止服务：Ctrl + C
```

### 方式二：Node.js

```bash
cd city-walk
npx serve -l 8080
# 或：npx http-server -p 8080
# 浏览器访问 http://localhost:8080
```

### 方式三：VS Code / Trae 插件

安装 **Live Server** 插件 → 右键 `index.html` → `Open with Live Server`。

### 方式四：直接打开（不推荐）

由于项目已改用 ES Modules（浏览器对 `file://` 下的模块加载有跨域限制），请使用上面的本地服务器方式访问。直接双击 `index.html` 会因模块被拦截而白屏，不再支持。

> 端口冲突时更换端口号即可，如 `python3 -m http.server 8081`。
> 首次部署体验建议新开浏览器隐私窗口，可从引导页开始完整流程。

## PWA 安装与离线

- **安装**：通过 `http(s)` 打开页面后，Chrome / Edge 地址栏会出现安装图标，可安装到桌面或手机主屏幕；安装后以独立窗口运行（`display: standalone`）
- **离线**：Service Worker 在首次访问时预缓存 HTML / CSS / JS / 图标 / manifest；断网或服务器停止后仍可打开应用，并完整走通「五题 → 推荐 → 逐站打卡 → 足迹」流程（大模型请求失败自动使用内置内容）
- **缓存更新**：修改 `service-worker.js` 中的 `CACHE_VERSION` 即可让新版本生效并清理旧缓存；导航请求采用网络优先策略，联网时总能拿到最新页面
- **字体离线**：Google Fonts 采用异步加载，不阻塞首屏；首次在线访问后字体会进入运行时缓存，离线时优先使用 `css/fonts.css` 声明的本机手写字体，最后回退系统字体

## 打卡成就与足迹海报

- **统计数据**：浏览城市数、累计打卡景点数、便签数、连续打卡天数（今日未打卡时从昨天向前连续计算，断档即归零）
- **成就体系**：数据驱动（`js/data.js` 的 `ACHIEVEMENTS`），按景点数 / 城市数 / 通关城市数 / 便签数 / 连续打卡天数解锁，共 10 枚，卡片展示进度条与达成状态
- **足迹海报**：足迹页点击「生成海报」，将当前手绘地图（城市路线或全国大盘）与统计、成就摘要合成为 1000×1400 的 PNG，弹层内可预览、长按保存或点击下载

## 自动化冒烟测试

测试基于 Node + puppeteer-core 驱动本机 Chrome/Chromium，自动启动静态服务器，每个用例使用独立浏览器上下文，互不污染数据。

```bash
npm install     # 仅安装测试依赖 puppeteer-core
npm test        # 运行全部冒烟用例
# 指定浏览器或端口：
CHROME_PATH=/usr/bin/chromium PORT=8099 npm test
```

覆盖用例（6 组）：

| 用例 | 校验点 |
| --- | --- |
| 主流程 | 引导 → 五题 → 推荐 → 逐站打卡（含写便签）→ 足迹统计与便签墙 |
| 存储 | 旧 localStorage 迁移、刷新后 IndexedDB 持久化、JSON 导出/导入、非法备份拒绝 |
| LLM 降级 | 15s 超时（AbortController）、非 JSON 输出、AI 违背硬约束 → 均回退本地内容 |
| 存储异常 | 模拟 IndexedDB 写入失败触发 `onError`；禁用 IndexedDB 时降级 localStorage 且数据保留 |
| PWA | manifest 字段、Service Worker 预缓存清单、离线重载并完成推荐流程 |
| 分享 | 成就墙渲染、足迹海报生成 1000×1400 PNG |

> 测试依赖本机已安装 Chrome / Chromium（可用 `CHROME_PATH` 指定），不参与应用运行时。

## 数据存储与备份

| 项目 | 说明 |
| --- | --- |
| 主存储 | IndexedDB（数据库 `citywalk`，对象仓库 `kv`），容量按浏览器配额，远大于 localStorage 的 5MB，便于存放压缩后的 base64 照片 |
| 兼容降级 | 浏览器不支持 / 禁用 IndexedDB（如部分隐私模式）时自动退回 localStorage，功能完整、容量受限 |
| 旧数据迁移 | 首次启动自动检测 localStorage 中 `citywalk_` 前缀的旧数据，写入 IndexedDB 后清理旧键，用户无感知；迁移完成标记 `citywalk_migrated` |
| 读写策略 | 启动时全量读入内存缓存，业务层同步读取；写入先更新缓存再异步落盘，页面操作不卡顿 |
| 配额异常 | IndexedDB / localStorage 写入失败时通过 `AppStore.onError` 通知界面提示，不中断主流程 |
| 导出 / 导入 | 设置页「数据管理」可导出整份旅程 JSON（含版本号与导出时间），换设备或清缓存后导入即可恢复；导入前二次确认，导入后自动刷新 |

导出的 JSON 结构：

```json
{
  "app": "city-walk",
  "version": 1,
  "exportedAt": "2026-12-16T07:00:00.000Z",
  "data": {
    "settings": {}, "onboarded": true, "visited": {}, "trip": null,
    "notes": [], "checkins": []
  }
}
```

## 代码结构（ES Modules）

- **入口唯一**：`js/app.js` 作为 `<script type="module">` 入口，按 `import` 关系加载数据、存储、LLM、地图与视图
- **视图按页拆分**：`js/views/` 下每个页面一个模块，公共工具集中在 `shared.js`，由 `views/index.js` 聚合成 `AppViews`，路由只依赖 render 函数名
- **公共工具复用**：`esc` / `fmtTime` / `toast` / `go` / `mount` / 下载与时间戳工具统一由 `shared.js` 提供，避免各页面重复实现
- **内存状态**：`js/state.js` 单独管理选择进度、推荐结果与足迹浏览状态，刷新即重置

## 页面流程

```
引导页 → 城市推荐（图鉴）→ 关键词五选 → 推荐结果（城市+路线）
       → 逐站打卡（指南/写便签）→ 全部完成 → 足迹地图
便签墙：随时查看/拖动/编辑/润色/筛选所有便签，补贴漏写的打卡点
设置：选择服务商（DeepSeek/Qwen/GLM/自定义）→ 填 API Key → 测试连接 / 清空数据
```

## 关键实现说明

- **路由**：hash 路由（`#/recommend`、`#/spot/:index` 等），无需服务端支持
- **推荐匹配策略**：区分「硬约束」与「软偏好」——南北方向、地貌风光为硬约束（采用过滤剔除，保证不推荐违背地理事实的城市）；心情、特色、玩法为软偏好（加权计分排序，特色权重最高）。AI 推荐结果同样做硬约束校验，违背时回退本地匹配
- **图片处理**：上传后经 canvas 压缩至最长边 800px / JPEG 0.75，控制存储体积
- **便签拖动**：Pointer Events 实现，位置以百分比存储，窗口缩放不偏移
- **日期格式**：前端统一 `YYYY-MM-DD HH:mm`
- **字体回退**：`css/fonts.css` 通过 `local()` 声明同名手写体（行楷 / 隶书 / 楷体等），Google Fonts 异步加载失败时仍保留手写气质，最终回退系统字体
- **离线缓存版本**：`service-worker.js` 的 `CACHE_VERSION` 变更会触发新 SW 安装并清理旧缓存
- **海报合成**：把页面中的手绘 SVG 地图克隆并内联样式后栅格化为 Image，再用 Canvas 绘制纸张底纹、手绘边框、统计与成就摘要；地图栅格化失败时自动降级为无地图版本，不影响导出
- **日志**：路由切换、打卡、存储写入、AI 调用等关键节点均输出 `console.log`（前缀 `[CityWalk]`）

## 后续优化方向

### 已列入待办

- **大模型对话扩展城市库**：通过大模型对话交互，让用户可新增预设城市及各维度（南北/地貌/特色/玩法）的特征关键字，动态扩充推荐词库
- **后端同步**：当前数据保存在本机浏览器（IndexedDB），可导出 JSON 手动备份；后续考虑接入后端数据库实现跨设备同步

### 其他方向

- 真实地理位置与城市轮廓数据（接入地图 API）
- 多城市旅程并行与历史旅程归档
- 便签墙导出整墙图片 / 更多分享模板

## 变更记录

开发分支：`dev`（master 保持原版本，未做任何改动与合并）

| 提交主题 | 主要内容 |
| --- | --- |
| 存储升级 | localStorage → IndexedDB（内存缓存 + 异步落盘），旧数据自动迁移，IndexedDB 不可用降级 localStorage，写入异常通知，旅程数据 JSON 导出/导入 |
| PWA 离线 | manifest、应用图标、Service Worker 预缓存与离线回退、Google Fonts 异步加载 + `css/fonts.css` 本机字体回退 |
| 分享留存 | 打卡成就体系（10 枚，数据驱动）、连续打卡与累计统计、手绘足迹海报（1000×1400 PNG 导出） |
| 代码拆分 | 全量迁移 ES Modules，`views.js` 拆分为 `js/views/` 下 10 个页面模块，公共工具集中复用 |
| 冒烟测试 | `tests/smoke.cjs` 覆盖主流程、存储迁移、LLM 超时/JSON 容错/硬约束降级、存储异常降级、PWA 离线与海报导出 |
