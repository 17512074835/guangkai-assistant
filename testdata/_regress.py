import sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright
U = "http://127.0.0.1:4180/guangkai-assistant/"
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(U, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_timeout(5000)
    for _ in range(25):
        if "2072" in (pg.locator(".stats-grid").inner_text() if pg.locator(".stats-grid").count() else ""): break
        pg.wait_for_timeout(600)
    # 回归：开始刷题
    pg.locator("nav.tabbar").get_by_role("button", name="开始刷题", exact=True).click(); pg.wait_for_timeout(700)
    pg.select_option("#pick-course", label=pg.locator("#pick-course option", has_text="电子商务概论").inner_text())
    pg.locator(".page button.btn-primary", has_text="开始刷题").click(); pg.wait_for_timeout(1100)
    print("刷题:", pg.locator(".chip", has_text="/ 50 题").count() == 1, pg.locator(".chip", has_text="/ 50 题").first.inner_text() if pg.locator(".chip", has_text="/ 50 题").count() else "")
    pg.locator(".option").first.click(); pg.get_by_role("button", name="提交答案").click(); pg.wait_for_timeout(800)
    print("提交后结果框:", pg.locator(".result-box").count() == 1)
    pg.locator(".back-btn", has_text="结束本轮").click(); pg.wait_for_timeout(700)
    # 错题本
    pg.locator("nav.tabbar").get_by_role("button", name="错题本", exact=True).click(); pg.wait_for_timeout(700)
    pg.select_option("#wrong-course", label=pg.locator("#wrong-course option", has_text="电子商务概论").inner_text()); pg.wait_for_timeout(500)
    print("错题本:", pg.locator(".course-card").count() >= 1, pg.locator(".course-card").count())
    # 模拟考试
    pg.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click(); pg.wait_for_timeout(500)
    pg.get_by_role("button", name="模拟考试").first.click(); pg.wait_for_timeout(700)
    pg.select_option("#exam-course", label=pg.locator("#exam-course option", has_text="电子商务概论").inner_text())
    pg.fill("#exam-count", "3")
    pg.get_by_role("button", name="开始模拟考试").click(); pg.wait_for_timeout(1000)
    print("模拟考试开始:", pg.locator(".exam-grid").count() == 1)
    pg.locator(".option").first.click(); pg.wait_for_timeout(200)
    pg.locator(".sheet-actions button", has_text="交卷（未答").first.click(); pg.wait_for_timeout(400)
    pg.locator(".sheet button", has_text="确认交卷").click(); pg.wait_for_timeout(1300)
    print("模拟考试结果页:", "考试结果" in pg.locator("h1").inner_text())
    # 答案核查
    pg.locator("nav.tabbar").get_by_role("button", name="我的课程", exact=True).click(); pg.wait_for_timeout(600)
    for i in range(pg.locator(".course-card").count()):
        c = pg.locator(".course-card").nth(i)
        if c.locator(".course-name").inner_text().strip() == "电子商务概论":
            c.locator(".course-main").click(); break
    pg.wait_for_timeout(800)
    print("课程详情按钮: 网页抓题", pg.get_by_role("button", name="网页抓题").count(), "| PDF", pg.get_by_role("button", name="导入 PDF 题库").count(), "| 批量核查", pg.get_by_role("button", name="批量核查答案").count(), "| 薄弱分析", pg.get_by_role("button", name="薄弱知识点分析").count())
    pg.get_by_role("button", name="答案核查").first.click(); pg.wait_for_timeout(500)
    print("答案核查面板:", pg.locator(".sheet h2").inner_text() == "答案核查")
    pg.locator(".sheet button[aria-label=关闭]").click()
    # 每日签到（首页）
    pg.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click(); pg.wait_for_timeout(600)
    print("首页打卡卡片:", pg.locator(".reward-card").count() == 1, "| 已打卡或可签到:", ("今日已打卡" in pg.locator(".reward-card").inner_text()) or ("今日签到 +5 积分" in pg.locator(".reward-card").inner_text()))
    print("JS errors:", errs[:3])
    b.close()
