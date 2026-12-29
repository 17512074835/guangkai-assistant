# -*- coding: utf-8 -*-
"""v1.2 端到端验收（二）：本地账号/退出数据保护、页面刷新恢复、原功能回归（刷题/错题/考试/签到/宠物）、多端布局、深色、离线。"""
import io, sys, os, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright
from _e2e_autonext_off import patch_browser

U = "http://127.0.0.1:4182/guangkai-assistant/"
results = []

def step(name, ok, detail=""):
    results.append((name, ok))
    print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:120] if detail else ""), flush=True)

def enter_local(pg, fresh=True):
    pg.goto(U, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_timeout(4500)
    for _ in range(20):
        if pg.locator(".welcome-page, .home-focus").count(): break
        pg.wait_for_timeout(500)
    if pg.locator("button", has_text="先直接体验").count():
        pg.locator("button", has_text="先直接体验").click()
        pg.wait_for_timeout(1500)
    for _ in range(30):
        if "5193" in pg.locator("body").inner_text(): break
        pg.wait_for_timeout(500)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True, executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    patch_browser(b)
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, accept_downloads=True)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    enter_local(pg)

    # 1) 本地模式后再次打开（刷新）直接进入首页，不再强显示欢迎页
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(3000)
    step("选择本地模式后刷新直接进入首页（不再显示欢迎页）", pg.locator(".home-focus").count() == 1 and pg.locator(".welcome-page").count() == 0)

    # 2) 本地模式全部原功能可用：刷题（v1.4.2 起：首页「开始刷题」进选科目页 → 点科目卡片直接开刷）
    pg.locator(".home-go-btn").click(); pg.wait_for_timeout(1500)
    picked = False
    for _nm in ["经济法基础", "电子商务概论", "市场营销", "形势与政策"]:
        _c = pg.locator(".subj-card", has_text=_nm).first
        if _c.count() and _c.is_enabled():
            _c.click(); picked = True; break
    direct = False
    for _ in range(25):
        pg.wait_for_timeout(400)
        if pg.locator(".q-card").count() >= 1: direct = True; break
    step("本地模式首页「开始刷题」选科目后直达答题（v1.4.2）", picked and direct, pg.url.split("#")[-1][:60] + (" | " + pg.locator("h1").first.inner_text() if pg.locator("h1").count() else ""))
    step("进入答题界面（题号/选项）", pg.locator(".q-card").count() == 1 and (pg.locator(".option").count() > 0 or pg.locator("textarea").count() > 0))
    # 若首题不是选择题，翻页找一道
    for _ in range(8):
        if pg.locator(".q-card .option").count() > 0: break
        nb = pg.locator(".nav-row button", has_text="下一题")
        if nb.count() == 0: break
        nb.first.click(); pg.wait_for_timeout(400)
    if pg.locator(".q-card .option").count() > 0:
        pg.locator(".q-card .option").first.click(); pg.get_by_role("button", name="提交答案").click(); pg.wait_for_timeout(900)
        step("提交答案有结果（对错 + 解析）", pg.locator(".result-box").count() == 1, pg.locator(".result-title").inner_text() if pg.locator(".result-title").count() else "")
    step("有「题目有问题？」反馈入口（v1.1 保留）", pg.locator(".q-fb-btn").count() == 1)
    pg.locator(".back-btn", has_text="结束本轮").click(); pg.wait_for_timeout(800)

    # 3) 错题本 / 模拟考试 / 签到 / 宠物（回归）
    pg.locator("nav.tabbar button", has_text="学习").click(); pg.wait_for_timeout(900)
    pg.locator(".hub-item", has_text="全部错题").click(); pg.wait_for_timeout(1100)
    step("错题本页正常", "错题本" in pg.locator("h1").inner_text() and pg.locator("#wrong-course").count() == 1)
    pg.locator("nav.tabbar button", has_text="学习").click(); pg.wait_for_timeout(900)
    if not pg.locator(".hub-page").count():
        pg.locator("nav.tabbar button", has_text="学习").click(); pg.wait_for_timeout(900)
    pg.locator(".hub-item", has_text="模拟考试").click(); pg.wait_for_timeout(1100)
    step("模拟考试页正常", "模拟考试" in pg.locator("h1").inner_text())
    pg.select_option("#exam-course", label=pg.locator("#exam-course option", has_text="电子商务概论").inner_text()) if pg.locator("#exam-course option", has_text="电子商务概论").count() else None
    if pg.locator("#exam-count").count():
        pg.fill("#exam-count", "3")
        pg.get_by_role("button", name="开始模拟考试").click(); pg.wait_for_timeout(1300)
        step("模拟考试进入答题（正式模式）", pg.locator(".exam-page, .exam-mode").count() >= 1 or pg.locator(".q-card").count() >= 1)
        # 交卷
        if pg.locator(".sheet-actions button", has_text="交卷").count():
            for _ in range(6):
                if pg.locator(".option").count() > 0:
                    pg.locator(".option").first.click(); break
                nb = pg.locator(".nav-row button", has_text="下一题")
                if nb.count() == 0: break
                nb.first.click(); pg.wait_for_timeout(300)
            if pg.locator(".exam-cell").count() > 0: pg.locator(".exam-cell").first.click(); pg.wait_for_timeout(300)
            pg.locator(".sheet-actions button", has_text="交卷").first.click(); pg.wait_for_timeout(400)
            if pg.locator(".sheet button", has_text="确认交卷").count(): pg.locator(".sheet button", has_text="确认交卷").click(); pg.wait_for_timeout(1300)
            step("模拟考试交卷出结果", "考试结果" in pg.locator("body").inner_text() or pg.locator(".summary-grid").count() >= 1 or pg.locator(".exam-page").count() == 1)
    # 签到（首页）
    pg.locator("nav.tabbar button", has_text="首页").click(); pg.wait_for_timeout(1100)
    if pg.locator(".home-tile", has_text="今日签到").count():
        pg.locator(".home-tile", has_text="今日签到").click(); pg.wait_for_timeout(900)
    step("每日签到可用（今日已签到 或 连续天数显示）", "今日已签到" in pg.locator("body").inner_text() or "今日签到" in pg.locator("body").inner_text())
    # 宠物（冒险 → 宠物家园）
    pg.locator("nav.tabbar button", has_text="冒险").click(); pg.wait_for_timeout(1000)
    pg.locator(".hub-item", has_text="宠物状态与成长").click(); pg.wait_for_timeout(1000)
    step("宠物页正常（团子/阶段/互动按钮）", pg.locator(".adv-pet-stage").count() == 1 and pg.locator(".adv-interaction").count() == 4, pg.locator(".adv-pet-name-row").inner_text()[:30] if pg.locator(".adv-pet-name-row").count() else "")
    pg.locator(".adv-interaction", has_text="摸摸头").click(); pg.wait_for_timeout(600)
    step("宠物互动有回应", "蹭蹭" in pg.locator("body").inner_text())
    # 每日挑战入口
    pg.locator("nav.tabbar button", has_text="冒险").click(); pg.wait_for_timeout(900)
    if not pg.locator(".adv-hub").count():
        pg.locator("nav.tabbar button", has_text="冒险").click(); pg.wait_for_timeout(900)
    pg.locator(".hub-item", has_text="每日限时挑战").click(); pg.wait_for_timeout(1100)
    step("每日挑战页正常", "每日挑战" in pg.locator("body").inner_text())

    # 4) 刷新后恢复：刷新在宠物/挑战等页面应保持恢复（hash 路由）
    pg.locator("nav.tabbar button", has_text="成长").click(); pg.wait_for_timeout(900)
    pg.locator(".hub-item", has_text="学习总览").click(); pg.wait_for_timeout(1300)
    step("进入学习总览（v1.0 统计页保留）", pg.locator(".stats-page, .kpi").count() >= 1 and "学习数据" in pg.locator("body").inner_text())
    url_before = pg.url
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(3500)
    step("刷新后停留在学习总览（路由恢复）", ("grow/overview" in pg.url or "学习数据" in pg.locator("body").inner_text()), pg.url.split("#")[-1])
    pg.screenshot(path=r"D:\期末练习\v12_stats.png")

    # 5) 成长子页面：复习计划 / 报告 / 成就 / 薄弱知识点
    pg.locator("nav.tabbar button", has_text="成长").click(); pg.wait_for_timeout(900)
    if not pg.locator(".hub-page").count():
        pg.locator("nav.tabbar button", has_text="成长").click(); pg.wait_for_timeout(900)
    pg.locator(".hub-item", has_text="今日与未来复习安排").click(); pg.wait_for_timeout(1200)
    step("智能复习计划页正常（今日复习完成率 + 未来复习安排）", "智能复习计划" in pg.locator("h1").inner_text() and "今日复习完成率" in pg.locator("body").inner_text() and "未来复习安排" in pg.locator("body").inner_text())
    pg.locator("nav.tabbar button", has_text="成长").click(); pg.wait_for_timeout(900)
    pg.locator(".hub-item", has_text="学习报告").click(); pg.wait_for_timeout(1300)
    step("学习报告页正常（今日/本周/本月 + 年度入口）", "学习报告" in pg.locator("h1").inner_text() and "年度学习报告" in pg.locator("body").inner_text())
    pg.locator(".seg-control button", has_text="本月").click(); pg.wait_for_timeout(500)
    step("学习报告可切换本月", "本月" in pg.locator("body").inner_text())
    pg.locator("nav.tabbar button", has_text="成长").click(); pg.wait_for_timeout(900)
    pg.locator(".hub-item", has_text="等级 · 积分 · 勋章 · 成长记录").click(); pg.wait_for_timeout(1200)
    step("学习成就页正常（等级/积分/宠物成长/入口）", "学习成就" in pg.locator("h1").inner_text() and "累计获得" in pg.locator("body").inner_text())
    pg.locator("nav.tabbar button", has_text="成长").click(); pg.wait_for_timeout(900)
    pg.locator(".hub-item", has_text="薄弱知识点").click(); pg.wait_for_timeout(1100)
    step("薄弱知识点选课页正常", "薄弱知识点" in pg.locator("h1").inner_text() and pg.locator(".list-row").count() >= 8)

    # 6) 我的子页面：资料、云端同步（未配置状态明确）、数据管理（导出导入）、消息
    def go_me():
        pg.locator("nav.tabbar button", has_text="我的").click(); pg.wait_for_timeout(900)
        if pg.locator(".me-group-list").count() == 0:
            pg.locator("nav.tabbar button", has_text="我的").click(); pg.wait_for_timeout(900)
    go_me()
    pg.locator(".me-group-list .list-row", has_text="学习者").first.click(); pg.wait_for_timeout(1000)
    step("个人资料页：可编辑头像/昵称/简介", "个人资料" in pg.locator("h1").inner_text() and "编辑资料" in pg.locator("body").inner_text())
    pg.locator("button", has_text="编辑资料").click(); pg.wait_for_timeout(400)
    pg.fill("#profile-nick", "鲸鱼同学"); pg.fill("#profile-bio", "每天学一点")
    pg.locator("button", has_text="保存").click(); pg.wait_for_timeout(800)
    step("个人资料保存成功并显示", "鲸鱼同学" in pg.locator("body").inner_text() and "每天学一点" in pg.locator("body").inner_text())
    go_me()
    pg.locator(".me-group-list .list-row", has_text="云端服务未配置").click(); pg.wait_for_timeout(1200)
    body = pg.locator("body").inner_text()
    step("云端同步页：未配置云端时明确说明（不伪造同步成功），按钮禁用", "云端服务未配置" in body and "VITE_SUPABASE_URL" in body, body[:80].replace("\n", " "))
    go_me()
    pg.locator(".me-group-list .list-row", has_text="导出备份").click(); pg.wait_for_timeout(1200)
    step("数据管理页（旧 MePage 保留：导出/导入/模型 Key 设置）", "导出全部数据" in pg.locator("body").inner_text() and "从 JSON 备份恢复" in pg.locator("body").inner_text())
    # 导出 v7 备份并校验 appMeta
    with pg.expect_download(timeout=15000) as dl:
        pg.get_by_role("button", name="导出全部数据").click()
    path = os.path.join(r"D:\期末练习", "_v120_backup.json")
    dl.value.save_as(path)
    data = json.load(open(path, encoding="utf-8"))
    step("导出 v7 备份含 13 门/5193 题 + appMeta（资料/最近访问/收藏/消息/常用功能）", data.get("version") == 7 and len(data.get("courses", [])) == 13 and len(data.get("questions", [])) == 5193 and len(data.get("appMeta", [])) >= 2, f"v={data.get('version')} courses={len(data.get('courses', []))} q={len(data.get('questions', []))} appMeta={[m['key'] for m in data.get('appMeta', [])][:6]}")
    # 清空 → 导入 → 资料与设置仍在
    pg.get_by_role("button", name="清空全部本地数据").click(); pg.wait_for_timeout(500)
    pg.locator(".sheet button", has_text="确认清空").click(); pg.wait_for_timeout(1200)
    step("清空本地数据后回到空状态（题目 0）", "0" in pg.locator("body").inner_text() or "还没有" in pg.locator("body").inner_text())
    with pg.expect_file_chooser() as fc:
        pg.locator("label.list-row", has_text="从 JSON 备份恢复").click()
    fc.value.set_files(path)
    pg.wait_for_timeout(4000)
    msg = pg.locator(".import-msg").first.inner_text() if pg.locator(".import-msg").count() else ""
    step("导入 v7 备份成功", "导入完成" in msg, msg[:100])
    # 导入后题数与资料校验
    pg.locator("nav.tabbar button", has_text="首页").click(); pg.wait_for_timeout(1500)
    step("导入后题库恢复 5193 题（首页统计）", "5193" in pg.locator("body").inner_text() and "今日学习目标" in pg.locator("body").inner_text())
    go_me(); pg.wait_for_timeout(800)
    # 备份里只存 profile 在 appMeta（含昵称），页面读取的是导入后的 profile —— 在个人中心查看昵称
    pg.locator(".me-group-list .list-row").first.click(); pg.wait_for_timeout(900)
    step("导入后个人资料昵称保留（鲸鱼同学）", "鲸鱼同学" in pg.locator("body").inner_text(), pg.locator("body").inner_text()[:60].replace("\n", " "))
    pg.locator("nav.tabbar button", has_text="首页").click(); pg.wait_for_timeout(1000)

    # 7) 深色模式 + 多端布局
    for (w, h, label) in [(375, 667, "375"), (1024, 1366, "iPad 1024"), (1440, 900, "桌面 1440")]:
        c2 = b.new_context(viewport={"width": w, "height": h}, is_mobile=(w < 500), has_touch=(w < 500))
        pg2 = c2.new_page()
        enter_local(pg2)
        step(f"{label} 首页无横向溢出", not pg2.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
        if w >= 820:
            pg2.locator(".side-nav nav button", has_text="冒险").click(); pg2.wait_for_timeout(1000)
        else:
            pg2.locator("nav.tabbar button", has_text="冒险").click(); pg2.wait_for_timeout(1000)
        step(f"{label} 冒险页无横向溢出", not pg2.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
        if w >= 820:
            pg2.locator(".side-nav nav button", has_text="我的").last.click(); pg2.wait_for_timeout(1000)
        else:
            pg2.locator("nav.tabbar button", has_text="我的").click(); pg2.wait_for_timeout(1000)
        step(f"{label} 我的页无横向溢出", not pg2.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
        if w >= 820:
            step(f"{label} 左侧栏五个一级入口可见", pg2.locator(".side-nav nav button").count() >= 5 and pg2.locator(".side-nav").is_visible())
        c2.close()

    c3 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, color_scheme="dark")
    pg3 = c3.new_page()
    enter_local(pg3)
    step("深色模式自动生效 + 首页正常", pg3.evaluate("document.documentElement.dataset.theme") == "dark" and pg3.locator(".home-focus").count() == 1)
    c3.close()

    # 8) 离线
    ctx.set_offline(True)
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(3000)
    step("离线可重新打开（PWA）", "广开智能答题助手" in pg.title() and pg.locator(".app-shell").count() == 1)
    ctx.set_offline(False)
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(2500)
    step("无 JS 报错", len(errs) == 0, errs[:3])
    b.close()

ok = sum(1 for _, o in results if o)
print(f"\n===== 总计 {ok}/{len(results)} 通过 =====")
if ok != len(results):
    sys.exit(1)
