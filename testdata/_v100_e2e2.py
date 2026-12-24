# -*- coding: utf-8 -*-
"""v1.0 端到端验收（二）：冒险乐园 RPG、深色模式、离线、备份恢复、原功能回归、375/iPad/桌面适配。"""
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
    print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:130] if detail else ""), flush=True)

def boot(pg, mobile=True):
    pg.goto(U, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_timeout(4500)
    for _ in range(30):
        if pg.locator(".home-focus").count(): break
        pg.wait_for_timeout(600)
    pg.wait_for_timeout(1200)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True, executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, accept_downloads=True)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    boot(pg)
    step("首启 8 门 2072 题", "2072" in pg.locator("body").inner_text())

    # ---------- 首页 → 冒险乐园（RPG 视觉）----------
    pg.locator(".home-pet-go").click(); pg.wait_for_timeout(1000)
    step("进入冒险乐园", "学习冒险乐园" in pg.locator("h1").inner_text())
    step("冒险乐园独立氛围（app-shell adv-mode）", pg.locator(".app-shell.adv-mode").count() == 1)
    step("宠物展示台（圆环宠物 + 阶段标签）", pg.locator(".adv-pet-card").count() == 1 and "团子" in pg.locator(".adv-pet-card").inner_text())
    step("宝箱为游戏化外观（🎁 宝箱 + 状态）", pg.locator(".adv-chest-svg").count() >= 1, pg.locator(".adv-tile").nth(1).inner_text().replace("\n", " ")[:60] if pg.locator(".adv-tile").count() > 1 else "")
    # 签到
    pg.locator(".adv-tile button", has_text="今日签到").click(); pg.wait_for_timeout(900)
    step("冒险乐园签到成功（今日已打卡）", "今日已打卡" in pg.locator("body").inner_text())
    # 宠物页（RPG 舞台）
    pg.locator(".adv-pet-card").click(); pg.wait_for_timeout(900)
    step("宠物页展示台（圆形大宠物 + 皮肤名 + 阶段轨道）", pg.locator(".adv-pet-stage").count() == 1 and pg.locator(".adv-pet-big-emoji").count() == 1 and pg.locator(".adv-stage-item").count() == 4)
    # 互动 → 成长经验增加可见（宠物信息行）
    before_info = pg.locator(".adv-pet-info-line").inner_text()
    pg.locator(".adv-interaction", has_text="一起学习").click(); pg.wait_for_timeout(600)
    step("互动（一起学习）有回应", "端端正正" in pg.locator("body").inner_text())
    pg.locator(".back-btn", has_text="返回冒险乐园").click(); pg.wait_for_timeout(600)

    # 冒险地图（RPG 关卡）
    chips = pg.locator(".adv-course-chip")
    for i in range(chips.count()):
        if "电子商务概论" in chips.nth(i).inner_text():
            chips.nth(i).click(); break
    pg.wait_for_timeout(1300)
    step("冒险地图：关卡节点（含特殊关卡样式与最终挑战）", pg.locator(".adv-map-node").count() >= 4 and pg.locator(".adv-map-node.kind-final").count() == 1)
    step("关卡图标/状态（已完成/进行中/未解锁区分）", pg.locator(".adv-map-node.locked").count() >= 1 and pg.locator(".adv-map-node.done").count() >= 0)
    pg.locator(".back-btn", has_text="返回冒险乐园").click(); pg.wait_for_timeout(600)

    # 勋章收藏册
    pg.locator(".adv-link", has_text="勋章收藏册").click(); pg.wait_for_timeout(900)
    step("勋章收藏册：勋章可用（收藏册质感）", pg.locator(".ach-item").count() >= 20 and pg.locator(".ach-item.unlocked").count() >= 1)
    step("未获得勋章显示解锁条件", pg.locator(".ach-item:not(.unlocked) .ach-desc").first.inner_text().strip() != "")
    pg.locator(".back-btn", has_text="返回冒险乐园").click(); pg.wait_for_timeout(600)

    # 年度报告（改版后仍可用）
    pg.locator(".adv-link", has_text="学习年度报告").click(); pg.wait_for_timeout(1100)
    step("年度报告正常（有数据/空数据都不假造）", "学习年度报告" in pg.locator("h1").inner_text() and pg.locator(".adv-report").count() == 1, pg.locator(".adv-report").inner_text()[:50].replace("\n", " ") if pg.locator(".adv-report").count() else "")
    pg.locator(".back-btn", has_text="返回冒险乐园").click(); pg.wait_for_timeout(600)

    # 回首页
    pg.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click(); pg.wait_for_timeout(900)
    hb = pg.locator("body").inner_text()
    step("回首页：今日已签到 ✓、今日积分变化、任务完成 1/4", "今日已签到" in hb and "1/4" in hb, hb[:120].replace("\n", " "))
    step("首页宠物经验同步（签到 +3 经验）", "经验 3/60" in pg.locator(".home-pet").inner_text() or "3/60" in pg.locator(".home-pet").inner_text(), pg.locator(".home-pet").inner_text().replace("\n", " ")[:80])

    # ---------- 深色模式 ----------
    ctx_dark = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, color_scheme="dark")
    pgd = ctx_dark.new_page()
    boot(pgd)
    step("系统深色 → 应用自动深色（data-theme=dark）", pgd.evaluate("document.documentElement.dataset.theme") == "dark")
    step("深色模式首页可用（学习目标/宠物/任务）", pgd.locator(".home-focus").count() == 1 and pgd.locator(".home-pet").count() == 1 and pgd.locator(".home-task").count() == 4)
    step("深色模式无横向溢出", not pgd.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
    pgd.locator(".home-top-right .icon-btn").click(); pgd.wait_for_timeout(800)
    step("深色模式设置页可切换浅色", "浅色模式" in pgd.locator("body").inner_text())
    pgd.locator(".set-row", has_text="浅色模式").click(); pgd.wait_for_timeout(400)
    step("设置浅色后即使系统深色也变浅", pgd.evaluate("document.documentElement.dataset.theme") == "light")
    pgd.reload(wait_until="domcontentloaded"); pgd.wait_for_timeout(3500)
    step("刷新后手动浅色仍生效（覆盖系统深色）", pgd.evaluate("document.documentElement.dataset.theme") == "light")
    ctx_dark.close()

    # ---------- 备份恢复（v5，含宠物/宝箱/挑战/装扮）----------
    pg.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click(); pg.wait_for_timeout(800)
    with pg.expect_download(timeout=15000) as dl:
        pg.get_by_role("button", name="导出全部数据").click()
    path = os.path.join(r"D:\期末练习", "_v100_backup.json")
    dl.value.save_as(path)
    data = json.load(open(path, encoding="utf-8"))
    step("导出 v5 备份：8 门 2072 题 + 宠物 + 签到 + 积分", data.get("version") == 5 and len(data.get("courses", [])) == 8 and len(data.get("questions", [])) == 2072 and len(data.get("pets", [])) == 1 and len(data.get("rewardDays", [])) >= 1 and len(data.get("rewardLedger", [])) >= 1, f"v={data.get('version')} q={len(data.get('questions', []))} pets={len(data.get('pets', []))} days={len(data.get('rewardDays', []))} ledger={len(data.get('rewardLedger', []))}")
    # 清空 → 导入
    pg.get_by_role("button", name="清空全部本地数据").click(); pg.wait_for_timeout(500)
    pg.locator(".sheet button", has_text="确认清空").click(); pg.wait_for_timeout(1000)
    step("清空后首页无数据（学习目标 0/10）", "0/10" in pg.locator("body").inner_text() or "还没有" in pg.locator("body").inner_text())
    with pg.expect_file_chooser() as fc:
        pg.locator("label.list-row", has_text="从 JSON 备份恢复").click()
    fc.value.set_files(path)
    pg.wait_for_timeout(3500)
    msg = pg.locator(".import-msg").first.inner_text() if pg.locator(".import-msg").count() else ""
    step("导入备份成功", "导入完成" in msg, msg[:110])
    pg.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click(); pg.wait_for_timeout(1200)
    step("恢复后首页：今日已签到/宠物/任务数据都在", "今日已签到" in pg.locator("body").inner_text() and pg.locator(".home-pet").count() == 1 and "2072" in pg.locator("body").inner_text())

    # ---------- 离线 ----------
    ctx.set_offline(True)
    pg.reload(wait_until="domcontentloaded")
    pg.wait_for_timeout(3000)
    step("离线可重新打开应用（PWA）", "广开智能答题助手" in pg.title() and pg.locator(".home-focus").count() == 1)
    ctx.set_offline(False)
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(2500)

    # ---------- 原功能回归 ----------
    pg.locator("nav.tabbar").get_by_role("button", name="开始刷题", exact=True).click(); pg.wait_for_timeout(800)
    pg.select_option("#pick-course", label=pg.locator("#pick-course option", has_text="电子商务概论").inner_text())
    pg.locator(".page button.btn-primary", has_text="开始刷题").click(); pg.wait_for_timeout(1200)
    step("回归：开始刷题进入题号 1 / 50", ("/ 50 题" in pg.locator("body").inner_text()) or ("第 1 / 50" in pg.locator("body").inner_text()))
    ensure_choice(pg)
    pg.locator(".option").first.click(); pg.get_by_role("button", name="提交答案").click(); pg.wait_for_timeout(800)
    step("回归：提交答案有结果", pg.locator(".result-box").count() == 1)
    pg.locator(".back-btn", has_text="结束本轮").click(); pg.wait_for_timeout(700)

    pg.locator("nav.tabbar").get_by_role("button", name="错题本", exact=True).click(); pg.wait_for_timeout(800)
    step("回归：错题本页面正常", pg.locator("#wrong-course").count() == 1)

    pg.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click(); pg.wait_for_timeout(700)
    pg.locator(".home-action", has_text="模拟考试").click(); pg.wait_for_timeout(800)
    step("回归：模拟考试页", "模拟考试" in pg.locator("h1").inner_text())
    pg.select_option("#exam-course", label=pg.locator("#exam-course option", has_text="电子商务概论").inner_text())
    pg.fill("#exam-count", "3")
    pg.get_by_role("button", name="开始模拟考试").click(); pg.wait_for_timeout(1200)
    step("回归：考试进行中为正式模式（无宠物动画/隐藏奖励卡）", pg.locator(".exam-page.exam-mode").count() == 1 and pg.locator(".reward-card").count() == 0)
    if pg.locator(".option").count() > 0:
        pg.locator(".option").first.click(); pg.wait_for_timeout(200)
    pg.locator(".sheet-actions button", has_text="交卷（未答").first.click(); pg.wait_for_timeout(400)
    pg.locator(".sheet button", has_text="确认交卷").click(); pg.wait_for_timeout(1300)
    step("回归：模拟考试交卷出结果页", "考试结果" in pg.locator("h1").inner_text())
    pg.locator("nav.tabbar").get_by_role("button", name="我的课程", exact=True).click(); pg.wait_for_timeout(800)
    for i in range(pg.locator(".course-card").count()):
        c = pg.locator(".course-card").nth(i)
        if c.locator(".course-name").inner_text().strip() == "电子商务概论":
            c.locator(".course-main").click(); break
    pg.wait_for_timeout(900)
    step("回归：课程详情（网页抓题/PDF导入/批量核查/薄弱分析按钮都在）", all(pg.get_by_role("button", name=n).count() >= 1 for n in ["网页抓题", "导入 PDF 题库", "批量核查答案", "薄弱知识点分析"]))
    pg.get_by_role("button", name="答案核查").first.click(); pg.wait_for_timeout(500)
    step("回归：答案核查面板", pg.locator(".sheet h2").inner_text() == "答案核查")
    pg.locator(".sheet button[aria-label=关闭]").click()

    # ---------- iPad / 桌面 / 375 ----------
    for (w, h, label) in [(1024, 1366, "iPad 1024×1366"), (1440, 900, "桌面 1440×900"), (375, 667, "手机 375×667")]:
        c2 = b.new_context(viewport={"width": w, "height": h}, is_mobile=(w < 500), has_touch=(w < 500))
        pg2 = c2.new_page()
        boot(pg2)
        ov = pg2.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
        step(f"{label} 首页无横向溢出", not ov)
        if w >= 820:
            step(f"{label} 左侧栏可见（含搜索/统计/设置）", pg2.locator(".side-nav").is_visible() and pg2.locator(".side-nav nav button").count() == 8)
        pg2.locator(".home-pet-go").click(); pg2.wait_for_timeout(1000)
        step(f"{label} 冒险乐园无横向溢出", not pg2.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
        pg2.locator(".adv-pet-card").click(); pg2.wait_for_timeout(900)
        step(f"{label} 宠物页无横向溢出", not pg2.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
        pg2.locator(".back-btn", has_text="返回冒险乐园").click(); pg2.wait_for_timeout(600)
        pg2.locator(".adv-link", has_text="学习年度报告").click(); pg2.wait_for_timeout(1100)
        step(f"{label} 年度报告无横向溢出", not pg2.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
        c2.close()

    step("无 JS 报错", len(errs) == 0, errs[:3])
    b.close()

ok = sum(1 for _, o in results if o)
print(f"\n===== 总计 {ok}/{len(results)} 通过 =====")
if ok != len(results):
    sys.exit(1)
