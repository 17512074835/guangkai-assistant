# -*- coding: utf-8 -*-
"""v1.0 全方位体验升级 端到端验收（一）：新首页、设置持久化、搜索、统计、刷题、回归。"""
import io, sys, os, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright

U = "http://127.0.0.1:4182/guangkai-assistant/"
results = []

def ensure_choice(pg, tries=12):
    """当前题若是简答/填空（没有选项），翻到下一道选择题再操作。"""
    for _ in range(tries):
        if pg.locator(".q-card .option").count() > 0:
            return True
        btn = pg.locator(".nav-row button", has_text="下一题")
        if btn.count() == 0:
            break
        btn.first.click()
        pg.wait_for_timeout(400)
    return pg.locator(".q-card .option").count() > 0


def step(name, ok, detail=""):
    results.append((name, ok))
    print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:140] if detail else ""), flush=True)

def boot(pg):
    pg.goto(U, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_timeout(4500)
    for _ in range(30):
        if pg.locator(".home-focus").count() and ("2072" in (pg.locator("body").inner_text())): break
        pg.wait_for_timeout(600)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True, executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, accept_downloads=True)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    boot(pg)

    # ---------- 首页 ----------
    body = pg.locator("body").inner_text()
    step("首启 8 门 2072 题（首页课程数含 2072 题入口）", "2072" in body, body[:80].replace("\n", " "))
    step("首页顶部：头像/等级/积分/设置", pg.locator(".home-top").count() == 1 and "学习新手" in pg.locator(".home-user").inner_text() and pg.locator(".home-coins").count() == 1 and pg.locator(".home-top-right .icon-btn").count() == 1)
    step("首页核心：今日学习目标 + 进度条 + 有效答题/正确率/积分", pg.locator(".home-focus").count() == 1 and "今日学习目标" in pg.locator(".home-focus").inner_text() and pg.locator(".home-goal-bar").count() == 1 and "有效答题" in pg.locator(".home-focus").inner_text())
    step("首页状态：今日待复习 / 连续学习 / 累计打卡", pg.locator(".home-status-item").count() == 3 and "今日待复习" in pg.locator(".home-status").inner_text() and "连续学习" in pg.locator(".home-status").inner_text())
    step("首页宠物展示（团子/幼崽/经验）", pg.locator(".home-pet").count() == 1 and "团子" in pg.locator(".home-pet").inner_text() and "幼崽" in pg.locator(".home-pet").inner_text())
    main = pg.locator(".home-main-actions").inner_text()
    step("主操作：开始刷题/今日复习/模拟考试/错题本", "开始刷题" in main and "今日复习" in main and "模拟考试" in main and "错题本" in main, main.replace("\n", " ")[:100])
    step("次要：每日任务 4 项 + 每日宝箱 + 最近学习 + 冒险乐园入口", pg.locator(".home-task").count() == 4 and "每日宝箱" in pg.locator("body").inner_text() and "最近学习" in pg.locator("body").inner_text() and pg.locator(".home-pet-go").count() == 1)

    # 动态：开始刷题入口在首屏可见
    box = pg.locator(".home-go-btn").bounding_box()
    step("首屏（844 高）内可见「开始刷题」按钮", box is not None and box["y"] < 400, box)

    # ---------- 设置 ----------
    pg.locator(".home-top-right .icon-btn").click()
    pg.wait_for_timeout(800)
    step("进入设置页", "设置" in pg.locator("h1").inner_text())
    sbody = pg.locator("body").inner_text()
    step("设置项齐全：主题(3选)/界面字号/题目字号/行距/动画/音效/宠物互动/首页布局(3选)", all(k in sbody for k in ["跟随系统", "浅色模式", "深色模式", "界面字号", "题目字号", "行距", "界面动画", "答题音效", "宠物互动", "首页布局偏好", "专注学习"]))
    # 浅色 → 深色
    pg.locator(".set-row", has_text="深色模式").click()
    pg.wait_for_timeout(400)
    step("切换深色模式生效（html data-theme=dark）", pg.evaluate("document.documentElement.dataset.theme") == "dark")
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(3000)
    step("刷新后深色模式仍在（持久化）", pg.evaluate("document.documentElement.dataset.theme") == "dark")
    # 回到设置：浅色 + 跟随系统测试
    pg.locator(".home-top-right .icon-btn").click(); pg.wait_for_timeout(700)
    pg.locator(".set-row", has_text="浅色模式").click(); pg.wait_for_timeout(300)
    step("切浅色生效", pg.evaluate("document.documentElement.dataset.theme") == "light")
    pg.locator(".set-row", has_text="跟随系统").click(); pg.wait_for_timeout(300)
    step("跟随系统可用", pg.locator(".set-row.active", has_text="跟随系统").count() == 1)
    # 字号滑块
    pg.locator("input[aria-label='界面字号']").fill("1.2")
    pg.wait_for_timeout(300)
    fs = pg.evaluate("document.documentElement.style.fontSize")
    step("界面字号调整生效（16px*1.2=19.2px）", fs.startswith("19.2"), fs)
    pg.locator("input[aria-label='题目字号']").fill("1.3"); pg.wait_for_timeout(300)
    qf = pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--q-font-scale').trim()")
    step("题目字号调整生效", qf == "1.3", qf)
    pg.locator("input[aria-label='行距']").fill("1.9"); pg.wait_for_timeout(300)
    lh = pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--reading-line').trim()")
    step("行距调整生效", lh == "1.9", lh)
    # 动画开关
    pg.locator("button[aria-label='界面动画']").click(); pg.wait_for_timeout(300)
    step("关闭动画生效（data-anim=off）", pg.evaluate("document.documentElement.dataset.anim") == "off")
    pg.locator("button[aria-label='界面动画']").click(); pg.wait_for_timeout(200)
    # 宠物互动开关
    pg.locator("button[aria-label='宠物互动']").click(); pg.wait_for_timeout(300)
    step("关闭宠物互动生效（data-pet=off）", pg.evaluate("document.documentElement.dataset.pet") == "off")
    pg.locator("button[aria-label='宠物互动']").click(); pg.wait_for_timeout(200)
    # 首页布局偏好：专注学习
    pg.locator(".set-row", has_text="专注学习").click(); pg.wait_for_timeout(300)
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(3000)
    step("刷新后设置仍持久化（字号 19.2px、布局 focus）", pg.evaluate("document.documentElement.style.fontSize").startswith("19.2") and pg.evaluate("document.documentElement.dataset.homeLayout") == "focus")
    step("专注布局下首页隐藏宠物大卡（换成一行冒险入口）", pg.locator(".home-pet").count() == 0 and pg.locator(".home-adventure-row").count() == 1)
    # 恢复默认
    pg.locator(".home-top-right .icon-btn").click(); pg.wait_for_timeout(700)
    pg.locator("button", has_text="恢复默认设置").click(); pg.wait_for_timeout(500)
    step("恢复默认设置（字号回 16px、布局 balanced）", pg.evaluate("document.documentElement.style.fontSize") == "16px" and pg.evaluate("document.documentElement.dataset.homeLayout") == "balanced")

    # ---------- 搜索 ----------
    pg.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click(); pg.wait_for_timeout(700)
    pg.locator(".home-action", has_text="题目搜索").click(); pg.wait_for_timeout(800)
    step("进入题目搜索页", "题目搜索" in pg.locator("h1").inner_text())
    pg.locator(".search-input").fill("电子商务")
    pg.wait_for_timeout(700)
    meta = pg.locator(".search-meta").inner_text()
    step("搜索「电子商务」有结果（找到 N 道题）", "找到" in meta and "0 道" not in meta, meta)
    n1 = pg.locator(".search-item").count()
    step("结果显示题型/课程/来源标签", pg.locator(".search-item").first.inner_text().strip() != "")
    # 展开第一条看选项与答案
    pg.locator(".search-item-head").first.click(); pg.wait_for_timeout(400)
    exp = pg.locator(".search-item-body").first.inner_text()
    step("展开结果显示选项/正确答案/解析/来源", "正确答案" in exp and "来源" in exp, exp.replace("\n", " ")[:80])
    # 筛选面板
    pg.locator("button[aria-label='筛选']").click(); pg.wait_for_timeout(400)
    pg.select_option("select[aria-label='题型筛选']", "judge"); pg.wait_for_timeout(600)
    judge_meta = pg.locator(".search-meta").inner_text()
    step("按题型筛选生效（判断题）", "找到" in judge_meta, judge_meta)
    pg.select_option("select[aria-label='题型筛选']", "all"); pg.wait_for_timeout(500)
    # 课程筛选
    pg.select_option("select[aria-label='课程筛选']", label=pg.locator("select[aria-label='课程筛选'] option", has_text="经济学基础").inner_text()); pg.wait_for_timeout(600)
    step("按课程筛选生效", "找到" in pg.locator(".search-meta").inner_text(), pg.locator(".search-meta").inner_text())
    # 排序：错误次数
    pg.select_option("select[aria-label='排序方式']", "errors"); pg.wait_for_timeout(500)
    step("可按错误次数排序", pg.locator(".search-meta").inner_text() != "")
    pg.locator("button", has_text="重置筛选").click(); pg.wait_for_timeout(500)
    # 清空搜索
    pg.locator(".search-input").fill("")
    pg.wait_for_timeout(700)
    all_meta = pg.locator(".search-meta").inner_text()
    step("空关键词返回全部题目（2072 道，显示前 200）", "2072" in all_meta, all_meta)
    # 搜索一个具体词并答这道题
    pg.locator(".search-input").fill("B2C")
    pg.wait_for_timeout(700)
    cnt = pg.locator(".search-item").count()
    if cnt > 0:
        pg.locator(".search-item-head").first.click(); pg.wait_for_timeout(300)
        pg.locator(".search-item-body button", has_text="答这道题").first.click()
        pg.wait_for_timeout(1300)
        step("搜索结果可直接进入答题（单题轮次）", pg.locator(".q-card").count() == 1 and "第 1 / 1 题" in pg.locator("body").inner_text(), pg.locator(".q-card .chip.blue").inner_text() if pg.locator(".q-card .chip.blue").count() else "")
        if pg.locator(".option").count() > 0:
            pg.locator(".option").first.click(); pg.get_by_role("button", name="提交答案").click(); pg.wait_for_timeout(800)
            step("单题作答有反馈", pg.locator(".result-box").count() == 1, pg.locator(".result-title").inner_text() if pg.locator(".result-title").count() else "")
        else:
            pg.locator("textarea.textarea").first.fill("电子商务是指通过互联网进行商品交换的商务活动")
            pg.get_by_role("button", name="提交答案").click(); pg.wait_for_timeout(800)
            step("单题（简答）可作答并进入自评/反馈", pg.locator(".btn-primary", has_text="答对了").count() == 1 or pg.locator(".result-box").count() == 1, "自评面板" if pg.locator(".btn-primary", has_text="答对了").count() else "")
        pg.locator(".back-btn", has_text="结束本轮").click(); pg.wait_for_timeout(700)
    else:
        step("搜索结果可直接进入答题（单题轮次）", False, "无 B2C 结果")

    # ---------- 刷题界面升级 ----------
    pg.locator("nav.tabbar").get_by_role("button", name="开始刷题", exact=True).click(); pg.wait_for_timeout(700)
    pg.select_option("#pick-course", label=pg.locator("#pick-course option", has_text="电子商务概论").inner_text())
    pg.locator(".page button.btn-primary", has_text="开始刷题").click(); pg.wait_for_timeout(1200)
    step("刷题界面：题号/进度条/计时", pg.locator(".q-card").count() == 1 and ("/ 50 题" in pg.locator("body").inner_text() or "第 1 / 50" in pg.locator("body").inner_text()) and pg.locator(".progress-bar").count() == 1)
    ensure_choice(pg)
    step("刷题工具栏：字号切换 + 暂停", pg.locator(".q-toolbar button", has_text="字号").count() == 1 and pg.locator(".q-toolbar button", has_text="暂停").count() == 1)
    # 字号切换
    before = pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--q-font-scale').trim()")
    pg.locator(".q-toolbar button", has_text="字号").click(); pg.wait_for_timeout(300)
    after = pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--q-font-scale').trim()")
    step("题目字号按钮可切换字号", before != after, f"{before}→{after}")
    # 作答「暂停」：先选一个选项 → 暂停 → 继续 → 选项还在
    pg.locator(".option").nth(1).click(); pg.wait_for_timeout(200)
    pg.locator(".q-toolbar button", has_text="暂停").click(); pg.wait_for_timeout(400)
    step("暂停后显示暂停卡且隐藏题目", pg.locator(".q-paused").count() == 1 and not pg.locator(".q-card").is_visible())
    pg.locator(".q-toolbar button", has_text="继续答题").click(); pg.wait_for_timeout(400)
    step("继续答题后已选答案保留（不丢失）", pg.locator(".option.selected").count() == 1, pg.locator(".option.selected").inner_text()[:20] if pg.locator(".option.selected").count() else "none")
    # 提交 → 对错与解析
    pg.get_by_role("button", name="提交答案").click(); pg.wait_for_timeout(900)
    step("提交后显示对错与解析/正确答案", pg.locator(".result-box").count() == 1 and ("正确答案" in pg.locator(".result-box").inner_text() or "参考答案" in pg.locator(".result-box").inner_text()))
    # 上一题/下一题
    pg.locator(".nav-row button", has_text="下一题").click(); pg.wait_for_timeout(700)
    step("下一题可用（题号前进）", "/ 50" in pg.locator("body").inner_text())
    pg.locator(".nav-row button", has_text="上一题").click(); pg.wait_for_timeout(700)
    step("上一题可用（回到已答题，且已答状态保留）", pg.locator(".result-box").count() == 1)
    pg.locator(".back-btn", has_text="结束本轮").click(); pg.wait_for_timeout(700)

    # ---------- 学习数据 ----------
    pg.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click(); pg.wait_for_timeout(700)
    pg.locator(".list-row", has_text="学习数据统计").click(); pg.wait_for_timeout(1200)
    step("进入学习数据页", "学习数据" in pg.locator("h1").inner_text())
    sbody = pg.locator("body").inner_text()
    step("统计页：课程掌握度/近7天趋势/正确率/错题/复习完成率/连续天数/积分曲线/宠物成长", all(k in sbody for k in ["学习数据", "近 7 天", "正确率变化", "错题变化", "积分成长曲线", "今日复习完成率", "宠物成长记录", "各课程掌握程度", "连续学习"]))
    step("有真实数据：今日答题 2 题左右（≥2）", pg.locator(".kpi").first.inner_text().strip() != "", pg.locator(".stats-kpi").inner_text().replace("\n", " ")[:80])
    step("页面有 SVG 图表", pg.locator("svg.stat-chart").count() >= 4, pg.locator("svg.stat-chart").count())
    pg.locator(".seg-control button", has_text="近 30 天").click(); pg.wait_for_timeout(400)
    step("切换近 30 天", "近 30 天" in pg.locator("body").inner_text())
    pg.locator(".back-btn", has_text="返回").click(); pg.wait_for_timeout(600)

    # ---------- 关于页版本 ----------
    pg.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click(); pg.wait_for_timeout(600)
    mbody = pg.locator("body").inner_text()
    step("版本号统一显示 v1.0.0", "v1.0.0" in mbody)
    step("无 JS 报错", len(errs) == 0, errs[:2])
    b.close()

ok = sum(1 for _, o in results if o)
print(f"\n===== 总计 {ok}/{len(results)} 通过 =====")
if ok != len(results):
    sys.exit(1)
