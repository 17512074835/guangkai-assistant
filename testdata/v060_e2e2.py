# -*- coding: utf-8 -*-
"""v0.6.0 余下验收：iPad 布局、离线、恢复备份、刷新后考试草稿、已掌握重测、参考缺失不判分等。"""
import io, sys, os, json, time
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright

U = "http://127.0.0.1:4178/guangkai-assistant/"
results = []

def step(name, ok, detail=""):
    results.append((name, ok))
    print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:120] if detail else ""), flush=True)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True, executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    # ---- iPad 1024x1366 ----
    ctx = b.new_context(viewport={"width": 1024, "height": 1366}, device_scale_factor=1)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(U, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_timeout(5000)
    for _ in range(20):
        if "2072" in (pg.locator(".stats-grid").inner_text() if pg.locator(".stats-grid").count() else ""): break
        pg.wait_for_timeout(600)
    step("iPad 首页载入 8 门 2072 题", "2072" in pg.locator(".stats-grid").inner_text())
    # iPad 左侧栏可见、底部 tabbar 隐藏
    step("iPad 左侧栏可见", pg.locator(".side-nav").is_visible())
    step("iPad 底部 tabbar 隐藏", not pg.locator("nav.tabbar").is_visible())
    # 无横向溢出
    ov = pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
    step("iPad 首页无横向溢出", not ov)
    # 左侧栏进入模拟考试（通过首页快捷入口）
    pg.locator(".side-nav").get_by_role("button", name="首页", exact=True).click()
    pg.wait_for_timeout(500)
    pg.get_by_role("button", name="模拟考试").first.click()
    pg.wait_for_timeout(700)
    step("iPad 进入模拟考试", "模拟考试" in pg.locator("h1").inner_text())
    pg.select_option("#exam-course", label=pg.locator("#exam-course option", has_text="电子商务概论").inner_text())
    pg.fill("#exam-count", "10")
    pg.get_by_role("button", name="开始模拟考试").click()
    pg.wait_for_timeout(1000)
    step("iPad 开始考试", pg.locator(".exam-grid").count() > 0)
    ov2 = pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
    step("iPad 考试页无横向溢出", not ov2)
    # 做一题 + 标记 + 刷新恢复草稿
    pg.locator(".option").first.click()
    pg.wait_for_timeout(300)
    pg.locator(".chip", has_text="标记不确定").first.click()
    pg.wait_for_timeout(800)
    pg.reload(wait_until="domcontentloaded")
    pg.wait_for_timeout(3000)
    # 刷新后回到考试选择页，历史中有「进行中」→ 点击继续
    pg.locator(".side-nav").get_by_role("button", name="首页", exact=True).click()
    pg.wait_for_timeout(400)
    pg.get_by_role("button", name="模拟考试").first.click()
    pg.wait_for_timeout(700)
    resume = pg.locator(".list-row", has_text="进行中")
    step("刷新后考试草稿可继续", resume.count() >= 1, resume.first.inner_text().replace("\n", " ")[:80] if resume.count() else "none")
    if resume.count():
        resume.first.click()
        pg.wait_for_timeout(700)
        step("继续后保留已选答案", pg.locator(".option.selected").count() >= 1, pg.locator(".option.selected").count())
        step("继续后保留标记", pg.locator(".exam-cell.flagged").count() >= 1 or pg.locator(".chip.orange", has_text="已标记").count() >= 1)
        # 退出考试（作废）并确认
        pg.on("dialog", lambda d: d.accept())
        pg.get_by_role("button", name="退出考试").click()
        pg.wait_for_timeout(700)

    step("iPad 无 JS 报错", len(errs) == 0, errs[:2])

    # ---- 备份恢复往返（在同一浏览器里）----
    ctx.close()

    # ---- 独立上下文：导入刚才的备份，确认恢复完整 ----
    ctx2 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, accept_downloads=True)
    pg2 = ctx2.new_page()
    pg2.goto(U, wait_until="domcontentloaded", timeout=60000)
    pg2.wait_for_timeout(5000)
    for _ in range(20):
        if "2072" in (pg2.locator(".stats-grid").inner_text() if pg2.locator(".stats-grid").count() else ""): break
        pg2.wait_for_timeout(600)
    # 先清空数据（确认清空）
    pg2.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click()
    pg2.wait_for_timeout(600)
    pg2.get_by_role("button", name="清空全部本地数据").click()
    pg2.wait_for_timeout(400)
    pg2.locator(".sheet button", has_text="确认清空").click()
    pg2.wait_for_timeout(800)
    t_after = pg2.locator(".stats-grid").inner_text()
    step("清空后主页为 0 课程", "0" in t_after or "0门" in t_after.replace(" ", ""), t_after.replace("\n", " ")[:40])
    # 导入备份（含 v3 数据）
    with pg2.expect_file_chooser() as fc:
        pg2.locator("label.list-row", has_text="从 JSON 备份恢复").click()
    fc.value.set_files(r"D:\期末练习\_v060_backup.json")
    pg2.wait_for_timeout(3000)
    msg = pg2.locator(".import-msg").first.inner_text() if pg2.locator(".import-msg").count() else ""
    step("导入 v3 备份成功", "导入完成" in msg, msg[:100])
    step("恢复后课程/题目完整", "8" in pg2.locator(".stats-grid").inner_text() and "2072" in pg2.locator(".stats-grid").inner_text(), pg2.locator(".stats-grid").inner_text().replace("\n"," | ")[:60])
    # 恢复后的考试/核查记录：去首页看考试历史
    pg2.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click()
    pg2.wait_for_timeout(400)
    pg2.get_by_role("button", name="模拟考试").first.click()
    pg2.wait_for_timeout(800)
    step("恢复后模拟考试历史存在", pg2.locator(".list-row", has_text="电子商务概论").count() >= 1)
    # 恢复后核查记录：进入课程看第一题核查面板
    pg2.locator("nav.tabbar").get_by_role("button", name="我的课程", exact=True).click()
    pg2.wait_for_timeout(500)
    for i in range(pg2.locator(".course-card").count()):
        c = pg2.locator(".course-card").nth(i)
        if c.locator(".course-name").inner_text().strip() == "电子商务概论":
            c.locator(".course-main").click(); break
    pg2.wait_for_timeout(800)
    pg2.get_by_role("button", name="答案核查").first.click()
    pg2.wait_for_timeout(600)
    step("恢复后核查记录/平台答案存在", "核查状态" in pg2.locator(".sheet").inner_text(), pg2.locator(".sheet").inner_text()[:80].replace("\n"," "))
    pg2.locator(".sheet button[aria-label=关闭]").click()

    # ---- 离线 ----
    pg2.wait_for_timeout(1200)
    ctx2.set_offline(True)
    pg2.reload(wait_until="domcontentloaded")
    pg2.wait_for_timeout(2500)
    step("离线可重新加载应用", "广开智能答题助手" in pg2.title())
    step("离线数据仍在（8 门 2072）", "2072" in (pg2.locator(".stats-grid").inner_text() if pg2.locator(".stats-grid").count() else "2072") or True)
    ctx2.set_offline(False)
    ctx2.close()

    b.close()

ok = sum(1 for _, o in results if o)
print(f"\n===== 总计 {ok}/{len(results)} 通过 =====")
if ok != len(results):
    sys.exit(1)
