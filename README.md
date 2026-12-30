# 广开智能答题助手  v1.6.0

广东开放大学学习者的刷题 PWA：课程管理、独立题库、PDF 导入、随机刷题、错题本、模拟考试、答案核查、每日打卡与奖励、学习冒险乐园（宠物 / 宝箱 / 挑战赛 / 冒险地图 / AI 学习伙伴 / 年度报告）与备份恢复。

## v1.4.0 体验修复与个性化（2026-12-26）

- 返回不闪屏：路由记录导航方向（前进 / 返回 / 切一级页 / 替换），返回与切换一级页不重播进场动画（`src/v140.css` 的 `.page-route.dir-back/.dir-tab/.dir-replace .page { animation: none }`）
- 每日宝箱独立页（`src/pages/ChestPage.tsx`，路由 `adventure/chest`）：首页宝箱卡片与冒险 Hub 的宝箱入口直达；未解锁时显示「今日有效答题 x/10 · 今日还未签到」并给出「去签到」「去刷题」按钮；开箱弹层与奖励写入复用 `openChest`
- 首页入口直达：开始刷题直接用记住的课程或第一门有题的课程自动开一轮（`learn/practice?courseId=…&auto=1` → `AnswerPage autoStart`）；消息按钮直达消息中心；题目搜索直达 `learn/search`；常用功能按 id 直达
- 误点放大修复：`index.html` viewport 加 `maximum-scale=1.0, user-scalable=no`；CSS `touch-action: manipulation`；`input/select/textarea { font-size: max(16px, 1em) }` 避免 iOS 聚焦自动放大
- 冒险地图按课程独立（`src/lib/courseTopics.ts`）：10 门内置课程各自一套主题关卡（如经济法基础→经济法概述与主体 / 公司与市场主体法 / 个人独资与合伙 / 合同法 / 竞争与消费者权益法 / 劳动与社会保障法 / 争议解决与仲裁 / 财税金融与会计法），只在本课程题库内分类，不再混入「市场营销 / 经济学基础」通用桶；自建/测试课程回退通用 `inferKnowledgePoint` 规则；薄弱知识点分析与知识点专项刷题共用课程专属分类
- 更新日志收拢为一条入口：关于页只显示一条「更新日志」（`src/lib/changelog.ts` 数据），点进去是 `me/changelog` 页按版本逐条列
- 五个一级页面（首页 / 学习 / 冒险 / 成长 / 我的）各自可选背景：默认 / 内置素材 / 渐变 / 纯色 / 上传图片，支持「全部页面统一」和逐页覆盖（单页优先，未单独设置回退统一背景）；存在 `profile.pageBackgrounds`，随备份 v7 与云同步保存；设置页「页面背景」入口跳到「头像与背景」页的页面背景区块；App 进程内切换一级页自动切换背景（`applyPageBackground`）
- 云同步：合并引擎（`src/lib/sync.ts`）与 `cloud.ts` 保持现状；未配置 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` 时仍为本地账号模式，SyncPage 明确显示未配置与配置方法；配置后登录云端账号即可使用
- 版本号 1.4.0（`src/version.ts`、`package.json`、`README`、关于页、iOS 工程 MARKETING_VERSION 1.4.0 / CURRENT_PROJECT_VERSION 140）；新增 `src/lib/v140.test.ts`（21 条）、`src/db/v140.test.ts`（9 条）、`testdata/_v140_e2e.py`（21 项）；题库 10 门 3164 题、题目 ID 与答案、学习记录未变

## v1.6.0 课程标星 / 全部题 / 保留进度 / 答题卡 / 背题模式（2026-12-31）

- 课程标星：课程卡 ★（`Course.starred`，`toggleCourseStar`），重点课置顶；首次启动自动把「客户服务管理 / 财务管理 / 人力资源」标星（`seedDefaultStarredCourses`，localStorage `gk-star-seed-v160`）
- 正常刷题 = 整门课全部题（`startRound` 不再 `slice(0, ROUND_SIZE)`）；50 题只用于模拟考试/知识点专项
- 保留进度：`Round.resumable` + `getResumableRound` / `firstUnansweredIndex` / `abandonRound`；退出不调用 `finishRound`，再进自动恢复并跳到第一道未答题；选科目页「继续上次」
- 答题卡：网格显示状态（没做/对/错/待核实），点格子跳题，可只显示没做的
- 背题模式：直接显示题目+答案+解析（独立非恢复轮次、不判分不写记录）
- 进度统计：选科目页/课程卡显示 已答 x/总数 + 正确率
- 收藏题目：刷题页 ☆ 收藏这道题（`appdata.toggleFavorite` kind=question）
- 模拟考结果页：百分制得分 + 及格/不及格
- 版本号 1.6.0；题库 13 门 5193 题与已有记录不动

## v1.5.0 并入工商企业管理题库（2026-12-30）

- 并入 `E:/zcbks/工商企业管理题库.xlsx`（6 门课 3430 行原始数据）：去重、清掉 388 组重复的选项顺序变体、跳过答案有分歧的 20 题与残缺/重复选项的 29 题、与现有题库题干相同但答案不同的 8 题不动
- 新增 3 门课程：供应链管理 486 题、现代企业管理 502 题、生产与运作管理 582 题；已有课程补题：财务管理 +288、客户服务管理 +71、人力资源 +100
- 内置题库从 10 门 3164 题 → 13 门 5193 题；新题 id 用 uuid，createdAt=导入时间，verificationStatus=source-answer；原有 3164 题 ID/答案/学习记录未动
- 题干清洗：去掉考试系统日期/「答题结束·答案已保存」前缀与题号前缀；「彩蛋」占位还原成（ ）；判断题统一 对/错
- 冲突/跳过清单在 `data/zcbks-conflicts.json`；导入脚本 `testdata/_zcbks_import.py`
- 版本号 1.5.0（`src/version.ts`、`package.json`、`package-lock.json`、README、changelog）

## v1.4.4 错题 5 次掌握 + 选完自动下一题（2026-12-28）

- 错题规则改为「连续答对 5 次才移出待复习（mastered=true）」：`WrongQuestion.correctStreak` 记录连续答对次数，`correctCount` 记录累计答对；答错清零并 errorCount+1；错题本界面显示「连续答对 x/5」；模拟考试交卷/自评同样按 5 次累计；`reopenWrongQuestion` 把连续次数归零
- 刷题自动下一题（默认开）：单选/判断题点击选项即提交，结果短暂展示 0.8 秒后自动跳到下一题；多选题保持「提交答案」按钮；简答/填空仍走自评；最后一题不自动跳
- 设置页「动效与声音」新增「选完答案自动下一题」开关（`prefs.autoNext`）
- 测试同步：`src/db/db.test.ts`、`exam.test.ts`、`reward.test.ts` 的掌握断言改为连续 5 次；新增中途答错清零用例；E2E 老脚本用 `testdata/_e2e_autonext_off.py` 注入 `autoNext:false`

## v1.4.2 按科目顺序刷题（2026-12-27）

- 刷题不再随机：首页「开始刷题」/学习页「按科目刷题」/首页常用功能「开始刷题」都先到「选科目」页（`learn/practice`）
- 选科目页：十门科目以卡片列出（科目名 + 题量 + 错题数），**点科目卡片直接开刷**；也保留下拉选择 + 「开始刷题 / 刷本课错题 / 本课模拟考试」按钮；无题科目置灰
- 顺序规则（`startRound`）：只取这一门科目的题；先按题库原顺序（录入时间 `createdAt` → `id`）出「这门课还没做过的题」，没做过的出完后再按原顺序出做过的题；一轮固定 50 题（不足全部）；错题模式同样按顺序只出本课待复习错题
- 「下一轮」：一轮做完点「下一轮」按当前顺序接着往后（刚做过的题排到后面），不再每次随机跳题
- 文案同步：首页/学习页/我的页「随机刷题」→「顺序刷题」；`nav.ts` 页面描述同步
- 登录体验：英文 `Invalid login credentials` 改成中文可行动提示（邮箱或密码不正确，去忘记密码或换邮箱注册）；已注册邮箱重复注册提示去登录；未验证邮箱提示查收验证邮件
- 认证回跳修复：邮件确认 / 找回密码链接的 `#access_token=…&refresh_token=…` 不再被路由初始化覆盖为 `#/home`
- 版本号 1.4.2；新增/更新单测（顺序出题、未做过优先、认证回跳、中文报错）

## v1.4.1 云端同步（2026-12-26）

- 云端服务设置（本机）：`我的 → 数据备份与同步 → 云端同步 → 云端服务设置（本机）`，填 Supabase 项目 URL 与 anon public key，点「保存并测试」立即生效（存本机 localStorage `gk-cloud-cfg-v1`，不写进代码/站点、不上传）。也支持构建期 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`（GitHub Secrets）随站点发布；两者都在时本机设置优先。
- 账号：`我的 → 账号与安全` 注册/登录云端账号；登录后保存 refresh_token 与到期时间，同步时快过期或遇到 401/403 自动续期并重试一次；邮件确认/重置链接回跳会自动接管登录态。
- 同步：`云端同步` 页「立即同步」= 拉云端 → 按类型合并导入 → 上传合并结果；上传/下载/合并两边各有单独按钮；显示本机/云端数量对比与自动同步状态。
- 自动同步：已配置且登录云端账号时，每 60 秒轮询（节流 3 分钟）+ 切回前台 + 网络恢复各尝试一次。
- 首次同步前本机安全备份：本机从未同步过时，首次同步前把当前全部数据存进 IndexedDB `meta`（不上传）；同步页可「恢复同步前备份」（合并导入，只补缺不删现有数据）。
- 验证方式：本地 mock Supabase（`testdata/_mock_supabase.py`，实现 `/auth/v1/*` 与 `/rest/v1/gk_sync` + RLS 校验）配合 `testdata/_v141_cloud_e2e.py` 两台隔离浏览器：注册→登录→首次同步上传 10 门 3164 题→第二台设备登录拉取并合并→双向新增答题记录→token 失效自动续期，22/22 通过；`src/lib/v141.test.ts` 18 条单测（URL 归一化/配置/续期/本机备份逻辑）。
- **真正跨设备使用只需两步**：① 在 Supabase 建免费项目并执行下面「云端同步（可选，Supabase）配置」的 SQL（建表 `gk_sync` + 开 RLS + 策略）；② 在应用 `云端同步 → 云端服务设置（本机）` 填该项目的 Project URL 与 anon public key（或把这两个值填进仓库 Secrets 让所有人默认可用）。当前仓库未配置任何真实 Supabase 项目，所以线上站点仍以本地账号模式运行，不会伪造同步成功。

## 在线使用（GitHub Pages 固定地址）

https://17512074835.github.io/guangkai-assistant/

首次在手机 / 电脑打开会自动载入内置题库（10 门课 · 3164 题，含「形势与政策」「经济法基础」）；也可在「我的」里手动一键载入。

- iPhone / iPad：Safari 打开上面地址 → 分享 → 添加到主屏幕，之后像 App 一样全屏运行，离线可用。
- 数据保存在本机 IndexedDB，可在「我的 → 导出全部数据」备份为 JSON。

## iOS 个人安装版（Capacitor 6，现行 v1.4.4）

同一份 React + Vite 应用同时构建为：

- **网页版 / PWA**：GitHub Pages 子路径 `BASE_PATH=/guangkai-assistant/`，产物 `dist/`
- **iOS 原生壳**：`BASE_PATH=/`，产物 `dist-ios/`，经 `npx cap sync ios` 拷入 `ios/App/App/public`，由 Xcode 编译

配置：`capacitor.config.ts`（appId `com.guangkai.assistant`、appName「广开智能答题助手」、webDir `dist-ios`）。
iOS 工程：`ios/App`（Xcode 工程 `App.xcodeproj`、共享 scheme `App`、`MainViewController.swift` 开启左缘右滑返回手势）。
图标：`ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png`（1024×1024，无 alpha）；启动图 `Splash.imageset`。

### 原生端适配要点

- 状态栏：文字颜色跟随应用深浅主题（`@capacitor/status-bar`）
- 安全区：页面全屏铺开，`env(safe-area-inset-top/bottom)` 处理刘海、灵动岛与底部手势条（`src/v130-ios.css` 只作用于 `html.native-ios`）
- 返回：启用 WKWebView `allowsBackForwardNavigationGestures`，左缘右滑触发 `history.back()` → `popstate`，与 hash 路由栈一致
- 导出文件：备份 JSON、课程数据、年度报告图片在原生端改为「写入沙盒 Cache + 系统分享面板（存储到文件 / AirDrop）」，网页端保持原 `<a download>`
- 数据：IndexedDB、题库、学习记录与网页版完全同一套代码；`dist-ios/builtin-backup.json` 随包内置，首次启动离线可用

### 构建方式

- 推送到 `main` 后 GitHub Actions 自动运行：`Deploy to GitHub Pages`（网页版）与 `iOS Build (Capacitor)`（macOS 15，`.github/workflows/ios.yml`）
- 工作流步骤：类型检查 → 单元测试 → `npm run build:ios` → `npx cap sync ios` → `pod install` → `xcodebuild build`（无签名编译验证，产物明确标注不可安装）→ 若仓库配置了 Apple 签名 Secrets 则 `xcodebuild archive` + `exportArchive` 导出已签名 IPA，并 `codesign --verify` 校验
- 签名 Secrets：`IOS_TEAM_ID`、`IOS_CERT_P12_BASE64`、`IOS_CERT_PASSWORD`、`IOS_PROVISIONING_PROFILE_BASE64`，可选 `IOS_EXPORT_METHOD`（默认 `development`）

### 免费 Apple 账号与自动化签名

免费个人 Apple ID 的 Personal Team 证书/描述文件需要在 Xcode 里交互式登录 Apple ID、并注册设备 UDID 后才能生成，且 7 天过期、最多 3 个 App、无推送；GitHub Actions 的 macOS 运行器没有交互式 Apple ID 会话，因此**免费账号无法在 CI 里全自动产出可安装的已签名 IPA**。可行路径：

1. 免费账号：在任意 Mac 上用 Xcode 打开 `ios/App/App.xcworkspace`（需先 `npx cap sync ios && pod install`），登录 Apple ID 选 Personal Team，连接 iPhone 15 Pro Max 后 Run；或使用 AltStore / Sideloadly 在 Windows 上用免费 Apple ID 自签（同样 7 天有效）。
2. 付费 Apple Developer Program（$99/年）：在 Apple Developer 后台创建证书 + 含设备 UDID 的 Ad Hoc/Development 描述文件，把 p12 与 mobileprovision 的 base64 写入上面的 Secrets，工作流即可自动产出可安装的签名 IPA。

## 本地开发（Windows 11，Node 20+）

```powershell
npm install
npm run dev        # http://127.0.0.1:5173
npm run build      # 产物在 dist/
npm run preview    # 预览构建产物
npm run test       # 单元测试（vitest）
```

## 部署

推送到 `main` 分支后，GitHub Actions 自动构建并发布到 GitHub Pages（见 `.github/workflows/deploy.yml`）。
构建时通过 `BASE_PATH=/guangkai-assistant/` 指定子路径。

## 功能

- 模拟考试：每科独立出卷（默认随机 50 题、可设时长），考试中不显示答案/解析，支持上一题/下一题/跳题/标记不确定，交卷前提示未作答数量，交卷后统一判分并保存成绩历史；简答/填空交卷后对照参考答案自评
- 答案核查：单题/批量联网搜索，显示来源名称、链接与结论（官方答案已确认 / 多来源交叉验证 / 单一来源参考 / 答案存在争议 / 暂时无法核实）；不把 AI 推测当标准答案、不自动覆盖原答案；保留原答案、核查记录与修改历史；可上传平台公布答案（最高优先级）
- 薄弱知识点分析：按课程统计正确率、每道题错误次数，归类知识点生成薄弱列表，可按知识点专项刷题
- 错题专项：按错误次数排序、重点错题收藏、每道题历史答题情况、已掌握错题可重新测试
- 每日打卡与奖励：手动签到（+5）/ 当天完成有效答题自动签到（每天只发一次）；连续签到 3/7/30 天额外 +10/+30/+100；当日 10 题 +5、50 题 +15、全部复习任务 +10；每日上限 100 分；积分明细、6 级等级（学习新手→知识大师）、9 个成就勋章、月度打卡日历；全部存 IndexedDB 并纳入 v4 备份
- v1.2.4 修复严重问题：①备份恢复/云端同步在设备已有课程时会跳过错题、答题历史、练习轮次、考试记录——改为本地已有课程也同样导入缺失记录（按 id 去重、不覆盖已有），sync.ts 三条入口统一走 importBackup；②PWA 预缓存内置题库 JSON，首次离线启动也能载入 10 门 3164 题，欢迎页题数改为真实统计（空库显示「—」），载入失败给出提示；③薄弱知识点「按此知识点专项刷题」读取 gk-kp-request 直接开轮。新增 src/db/v124.test.ts、src/lib/v124.test.ts 与 testdata/_v124_e2e.py。
- v1.2.3 界面修复与内置题库扩充：修复首页左上角显示内部称号 id（title-chest 等）——称号/头像框/背景统一经中文名解析（src/lib/dressNames.ts）；首页顶栏改为品牌 Logo +「广开智能答题助手」；统一页面标题、图标尺寸、间距、字体与导航栏；内置题库并入「广东开放大学-分科目题库」全部 10 份 PDF：10 门课 3164 题（新增「形势与政策」40 题，补齐 599 题，修复 52 道选项损坏题；31 题源 PDF 缺答案标为待核实，不编造）；已部署。
- v1.2.2 体验升级：返回逻辑修复（有上一页返回上一页，无上一页返回所属一级页面，不默认跳首页；保留滚动与筛选/搜索/选课状态；兼容浏览器前进后退与手机返回手势）· 个人中心自定义头像（上传/居中裁剪/缩放/更换/恢复默认）与背景（内置素材/上传图片/渐变/纯色）· 宠物形象升级（原创卡通 SVG 猫/狗/兔/狐/熊/龙，无 emoji、无外链；上传自定义宠物图；简单绘画板：画笔/颜色/橡皮/撤销/保存；待机/开心/睡觉/进食/升级动作；外观只写 artSpecies/customArt，等级经验与物种进度不变）· 备份 v7 兼容（自定义头像/背景/宠物外观随 appMeta 与 pets 一起导出恢复）
- v1.2.1 新增内置课程「经济法基础」（第 9 门 · 493 题：选择 293 / 判断 200，含 75 条解析，来源经济法基础（专）.pdf）；老用户启动自动补齐该课程，不影响已有课程与学习记录；内置题库由 8 门 2072 题增至 9 门 2565 题。
- v1.2.0 全站升级：欢迎页 + 本地模式 + 个人账号（本地账号 PBKDF2 / 可选 Supabase 云端）· 云端同步（按类型合并：答题/错题/课程/题目/流水/考试/核查按 id，签到与宝箱按日期，错题次数取大、掌握取「任一未掌握」、宠物经验取大不倒退、积分由流水重算不重复；首次同步前先导出本地备份）· 五一级页面导航架构（首页/学习/冒险/成长/我的）+ 二级/三级页面分类 + hash 路由栈（浏览器返回/系统返回手势）· 页面状态与滚动位置记忆（三级页面返回恢复滚动，底部导航切换保留各一级页面上次位置，刷新后恢复路由与滚动，筛选/搜索词/排序记忆）· 全局搜索（课程/题目/错题/知识点/功能/收藏）· 最近访问 · 收藏快捷入口（题目/知识点/功能 + 首页常用功能自定义）· 消息中心（复习/任务/签到/积分/等级/宠物/勋章/审核/同步）· 混合式个人中心（头像昵称简介/账号与安全/云端同步/我的学习/外观与个性化/数据管理/其他）· 题库数据库 v7 + 备份 v7（新增 appMeta：个人资料/收藏/最近访问/消息/常用功能；旧 v1–v6 备份可导入）
- v1.1.0 题库质量升级：全量题目质检（题干/选项/答案/解析/重复/来源检测，不修改原题）、题目质量状态（正常/待核实/题干异常/选项异常/答案异常/解析异常/疑似重复/人工确认无误，与答案可信度分开保存）、题库质量管理页（统计、按课程/题型/异常类型/可信度筛选、编辑题干选项答案解析、修改历史前后快照与恢复、人工确认正常、用户纠错反馈列表）、刷题页「题目有问题？」即时纠错、答案审核中心（联网搜题 + AI 审核建议，AI 与搜索都不改题库，必须用户点「确认并写入题库」才写入，保存原答案/来源/确认时间/修改历史并可恢复；支持无答案单选多选判断填空简答、来源冲突识别、搜索不到不编造）、结构损坏题自动隔离出随机练习与模拟考试（保留原题），数据库 v6 + 备份 v6（旧 v1–v5 备份可导入）
- v1.0.0 全方位体验升级：全新首页（头像/等级/积分/今日目标/待复习/连续学习/宠物/主操作入口）、独立「设置」页（主题浅色·深色·跟随系统、界面字号、题目字号、行距、动画开关、答题音效、宠物互动、首页布局偏好，全部本机持久化）、刷题界面升级（字号快捷切换、暂停/继续不丢答案、对错解析层级、音效）、全局题目搜索（关键词 + 课程/题型/核实状态/掌握状态筛选 + 按错误次数排序 + 结果直接答题）、学习数据统计页（课程掌握度、近 7/30 天趋势、正确率变化、错题变化、今日复习完成率、连续学习天数、积分成长曲线、宠物成长记录）、冒险乐园 RPG 视觉（宠物展示台与进化庆祝动画、宝箱外观、关卡地图样式、勋章收藏册质感）；package.json / 应用内 / README 版本统一为 1.0.0
- 学习冒险乐园（v0.9.0）：电子宠物（命名/互动/成长阶段/进化/皮肤）、每日宝箱（公开概率表）、每日挑战赛（10 题限时连击）、知识冒险地图（知识点关卡/困难关/最终挑战/错题挑战）、勋章收藏册（稀有度/隐藏成就/展示）、个人形象装扮（头像/头像框/背景/称号/宠物皮肤，积分兑换）、AI 学习伙伴（老师/考官/同学 + 错题讲解/简答训练/考试提问）、学习年度报告（数据真实 + 可生成分享图片）
- 课程管理：新建 / 编辑 / 删除（级联清理）/ 搜索 / 排序，课程名不重复
- 题库：手动添加 / 编辑 / 删除 / 搜索 / 判重；单选、多选、判断、填空、简答
- PDF 导入：浏览器内 pdf.js 提取文字 → 自动识别题干、选项、答案、解析 → 预览确认后写入；扫描件会明确提示
- 刷题：按课程随机抽 50 题（不足 50 抽全部），无重复；多选需完整匹配；答案待核实不判分；简答/填空按文字作答、对照参考答案自评\n- 网页抓题：粘贴试答回顾页 HTML 源码 / 书签工具一键抓取导出 JSON / 预览后导入\n- AI 讲解：填自己的 DeepSeek API Key 后，在刷题结果页让 AI 讲解（Key 只存本机）
- 错题本：按课程隔离，自动收录、累计错误次数、答对标记掌握、可重新作答
- 备份：导出全部 JSON、导入恢复（校验结构、重复跳过、失败不破坏原数据）
- PWA：Service Worker 离线缓存，断网可用

## 云端同步（可选，Supabase）配置

默认是**本地账号模式**（全部功能离线可用；注册/登录只在本机校验密码哈希；云端同步按钮明确显示未配置，不伪造成功）。

配置方式二选一或并用（本机设置优先）：
- **在应用里填（推荐，个人使用，无需重新部署）**：`我的 → 数据备份与同步 → 云端同步 → 填写 / 修改云端配置`，填 Project URL 与 anon public key，点「保存并测试」。仅存这台设备的浏览器，不上传、不进仓库。
- **构建期环境变量（所有人默认可用）**：GitHub 仓库 Secrets 配 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`，推送后 Pages 工作流重新构建站点。

要开启真正的跨设备同步，在 Supabase 建一个免费项目，然后：

1. 在 Supabase 的 SQL Editor 执行：

```sql
create table if not exists public.gk_sync (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.gk_sync enable row level security;
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.gk_sync to authenticated;
revoke all on public.gk_sync from anon;
drop policy if exists "own sync rows" on public.gk_sync;
create policy "own sync rows" on public.gk_sync
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 可选（推荐）：限制每个账号只能访问自己那一行；上面策略已足够
-- 在 Authentication → Providers → Email 里保持 Email 启用；如果不想收验证邮件，可关掉 "Confirm email"（仅个人自用）
```

2. 在 GitHub 仓库 Settings → Secrets and variables → Actions 添加：
   `VITE_SUPABASE_URL`（项目 URL）与 `VITE_SUPABASE_ANON_KEY`（anon public key，受 RLS 保护；**不要**填 service_role key）。
   工作流会用这两个变量构建前端（见 `.github/workflows/deploy.yml`）。
3. 邮箱验证 / 密码重置邮件由 Supabase Auth 发送；免费额度足够个人使用。

未配置这两个变量时，应用照常以本地模式运行。

> 实测发现：新项目「Enforce RLS / 不自动授予 Data API 权限」时，只建表 + RLS 策略会得到 `permission denied for table gk_sync`，必须补上面三条 `grant ... to authenticated` / `revoke ... from anon`（RLS 仍然生效：每个账号只能读写 `auth.uid() = user_id` 的那一行）。已在项目 muxwflqzepuocwshpiwa 执行并验证通过（真实 Supabase 端到端 10/10：注册→同步上传 3164 题→第二台设备拉取→双向合并→token 续期）。
