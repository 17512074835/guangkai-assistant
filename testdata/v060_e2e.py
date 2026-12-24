# -*- coding: utf-8 -*-
"""v0.6.0 端到端验收：模拟考试完整流程、答案核查、错题统计、薄弱知识点、历史记录、备份、数据完整性。"""
import io, sys, os, json, time
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright

U = "http://127.0.0.1:4178/guangkai-assistant/"
results = []

def step(name, ok, detail=""):
    results.append((name, ok))
    print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:120] if detail else ""), flush=True)

# 模拟搜索响应：让「核查」有稳定结果
def mock_search(route):
    url = route.request.url
    # 返回两条一致给出「B」的结果（其中一条官方）
    body = {
        "query": "x", "number_of_results": 2,
        "results": [
            {"title": "开放大学《电子商务概论》教材", "url": "https://www.ougd.cn/ebook/eco/1", "content": "B2C 电子商务是指企业与企业。正确答案：B"},
            {"title": "电子商务 B2C 题库 答案解析", "url": "https://www.example.com/quiz/1", "content": "B2C 电子商务是指（ ）之间的电子商务活动。正确答案：B"},
        ],
    }
    route.fulfill(status=200, content_type="application/json", body=json.dumps(body, ensure_ascii=False))

with sync_playwright() as p:
    b = p.chromium.launch(headless=True, executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, accept_downloads=True)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.route("**/searxng.world/**", mock_search)

    t0 = time.time()
    pg.goto(U, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_timeout(5000)
    for _ in range(30):
        txt = pg.locator(".stats-grid").inner_text() if pg.locator(".stats-grid").count() else ""
        if "2072" in txt: break
        pg.wait_for_timeout(600)
    step("首启自动载入 8 门 2072 题", "2072" in pg.locator(".stats-grid").inner_text(), f"{round(time.time()-t0,1)}s")

    # ---------- 首页入口：模拟考试 ----------
    pg.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click()
    pg.wait_for_timeout(400)
    step("首页有模拟考试快捷入口", pg.get_by_role("button", name="模拟考试").count() > 0)
    pg.get_by_role("button", name="模拟考试").first.click()
    pg.wait_for_timeout(600)
    step("进入模拟考试页", "模拟考试" in pg.locator("h1").inner_text())

    # 选课程 + 设置时间 + 开始
    pg.select_option("#exam-course", label=pg.locator("#exam-course option", has_text="电子商务概论").inner_text())
    pg.get_by_role("button", name="10 分钟").click()
    pg.fill("#exam-duration", "15")
    pg.fill("#exam-count", "20")
    pg.get_by_role("button", name="开始模拟考试").click()
    pg.wait_for_timeout(1200)
    step("开始模拟考试进入答题", pg.locator(".exam-grid").count() > 0, pg.locator(".chip", has_text="题").first.inner_text())
    step("考试中不显示答案/解析", pg.locator(".result-box").count() == 0 and pg.locator(".result-exp").count() == 0)
    step("有倒计时", "剩余" in pg.locator(".chip", has_text="剩余").inner_text())

    # 作答：第 1 题选一个，第 2 题标记不确定，第 3 题不答
    pg.locator(".option").first.click()
    pg.wait_for_timeout(200)
    pg.locator(".chip", has_text="标记不确定").first.click()
    pg.wait_for_timeout(200)
    step("标记不确定生效", pg.locator(".exam-cell.flagged").count() >= 1 or "已标记不确定" in pg.locator(".q-head").inner_text())
    # 跳题：点题号 5
    pg.locator(".exam-cell").nth(4).click()
    pg.wait_for_timeout(300)
    step("跳题到第 5 题", pg.locator(".chip", has_text="/ 20 题").count() > 0 and "第 5 / 20" in pg.locator(".chip", has_text="题").first.inner_text())
    # 第5题作答；第2题空着；找一道文本题（简答）尝试
    pg.locator(".option").first.click()
    pg.wait_for_timeout(200)
    pg.get_by_role("button", name="上一题").click()
    pg.wait_for_timeout(200)
    step("上一题可用", "第 4 / 20" in pg.locator(".chip", has_text="题").first.inner_text())

    # 交卷确认框：显示未作答数量（底部常驻「交卷（未答 N 题）」按钮）
    pg.locator(".sheet-actions button", has_text="交卷（未答").first.click()
    pg.wait_for_timeout(400)
    dialog_text = pg.locator(".sheet").last.inner_text()
    step("交卷前显示未作答数量", "未作答" in dialog_text and "题" in dialog_text, dialog_text.replace("\n", " ")[:80])
    pg.locator(".sheet button", has_text="确认交卷").click()
    pg.wait_for_timeout(1500)
    step("交卷后进入结果页", "考试结果" in pg.locator("h1").inner_text())
    res_text = pg.locator(".summary-card").inner_text().replace("\n", " ")
    step("结果页展示正确率/题数/用时", "正确率" in res_text and "用时" in res_text, res_text[:100])
    step("结果页有逐题回看", pg.locator(".list-row").count() >= 20, pg.locator(".list-row").count())
    body = pg.locator("body").inner_text()
    # 展开第一道错题，检查回看内容（逐题回看默认折叠）
    pg.locator(".list-row .link-btn").first.click()
    pg.wait_for_timeout(400)
    opened = pg.locator(".list-row").first.inner_text()
    step("错题回看显示我的答案与正确答案", "我的答案" in opened and "正确答案" in opened, opened[:80].replace("\n", " "))

    # 返回，检查考试历史
    pg.get_by_role("button", name="返回模拟考试").click()
    pg.wait_for_timeout(700)
    step("模拟考试历史已保存", pg.locator(".list-row", has_text="电子商务概论").count() >= 1, pg.locator(".list-row").first.inner_text().replace("\n", " ")[:80])

    # ---------- 错题本：错题归属 + 收藏 + 历史答题 ----------
    pg.locator("nav.tabbar").get_by_role("button", name="错题本", exact=True).click()
    pg.wait_for_timeout(500)
    pg.select_option("#wrong-course", label=pg.locator("#wrong-course option", has_text="电子商务概论").inner_text())
    pg.wait_for_timeout(500)
    cards = pg.locator(".course-card").count()
    step("考试未作答/答错进本课错题本", cards >= 1, f"{cards} 道错题")
    # 收藏一道
    first_card = pg.locator(".course-card").first
    star_before = first_card.locator(".chip", has_text="收藏").count()
    first_card.locator("button.chip").first.click()
    pg.wait_for_timeout(500)
    step("重点错题收藏可切换", pg.locator(".chip", has_text="重点").count() >= 1)
    # 历史答题
    first_card.get_by_role("button", name="查看答案、解析、历史与重做").click()
    pg.wait_for_timeout(400)
    first_card.get_by_role("button", name="这道题的历史答题情况").click()
    pg.wait_for_timeout(600)
    step("错题详情显示历史答题情况", "模拟考试" in first_card.inner_text() and "我的答案" in first_card.inner_text())

    # 排序 & 只看重点
    pg.get_by_role("checkbox").first.check()
    pg.wait_for_timeout(300)
    step("只看重点筛选生效", pg.locator(".course-card").count() >= 1 and pg.locator(".course-card").count() <= cards)
    pg.get_by_role("checkbox").first.uncheck()
    pg.wait_for_timeout(200)

    # ---------- 薄弱知识点分析 ----------
    pg.locator("nav.tabbar").get_by_role("button", name="我的课程", exact=True).click()
    pg.wait_for_timeout(600)
    for i in range(pg.locator(".course-card").count()):
        c = pg.locator(".course-card").nth(i)
        if c.locator(".course-name").inner_text().strip() == "电子商务概论":
            c.locator(".course-main").click(); break
    pg.wait_for_timeout(700)
    pg.get_by_role("button", name="薄弱知识点分析").click()
    pg.wait_for_timeout(900)
    step("薄弱知识点页打开", "薄弱知识点分析" in pg.locator("h1").inner_text())
    weak_body = pg.locator("body").inner_text()
    step("薄弱知识点列表有数据且显示错误次数", "错" in weak_body and "专项刷题" in weak_body, weak_body[weak_body.find("薄弱知识点列表"):][:100].replace("\n", " ") if "薄弱知识点列表" in weak_body else "no list")
    # 按知识点专项刷题
    pg.get_by_role("button", name="按此知识点专项刷题").first.click()
    pg.wait_for_timeout(1500)
    step("按知识点进入专项刷题", pg.locator(".q-card").count() > 0 and "专项刷题" in pg.locator("body").inner_text(), pg.locator(".chip", has_text="题").first.inner_text())

    # 退出本轮（专项刷题）
    pg.get_by_role("button", name="结束本轮").click()
    pg.wait_for_timeout(800)

    # ---------- 答案核查（单题） ----------
    pg.locator("nav.tabbar").get_by_role("button", name="我的课程", exact=True).click()
    pg.wait_for_timeout(500)
    for i in range(pg.locator(".course-card").count()):
        c = pg.locator(".course-card").nth(i)
        if c.locator(".course-name").inner_text().strip() == "电子商务概论":
            c.locator(".course-main").click(); break
    pg.wait_for_timeout(800)
    pg.get_by_role("button", name="答案核查").first.click()
    pg.wait_for_timeout(500)
    step("单题核查面板打开", pg.locator(".sheet h2").inner_text() == "答案核查")
    pg.get_by_role("button", name="联网核查这道题").click()
    pg.wait_for_timeout(1500)
    sheet_text = pg.locator(".sheet").inner_text()
    step("联网核查返回来源链接与结论", "参考来源" in sheet_text and "https://" in sheet_text and ("官方答案已确认" in sheet_text or "多来源交叉验证" in sheet_text or "单一来源参考" in sheet_text or "答案存在争议" in sheet_text or "暂时无法核实" in sheet_text), sheet_text[:160].replace("\n", " "))
    step("核查不自动覆盖原答案", pg.locator(".sheet").inner_text().find("采用这个答案") >= 0 or "已采用" in sheet_text or "与当前答案不同" not in sheet_text)
    # 若出现「采用这个答案」说明核查答案与当前不同 → 验证需确认后才改
    adopt_btn = pg.locator(".sheet button", has_text="采用这个答案")
    if adopt_btn.count():
        adopt_btn.first.click()
        pg.wait_for_timeout(300)
        step("采用答案需二次确认", pg.locator(".sheet button", has_text="确认采用").count() == 1)
        pg.locator(".sheet button", has_text="确认采用").first.click()
        pg.wait_for_timeout(600)
        step("采用后显示已采用", "已采用" in pg.locator(".sheet").inner_text())
    pg.locator(".sheet button[aria-label=关闭]").click()
    pg.wait_for_timeout(400)

    # 平台答案
    pg.get_by_role("button", name="答案核查").nth(1).click()
    pg.wait_for_timeout(400)
    pg.get_by_role("button", name="平台答案（最高优先级）").click()
    pg.wait_for_timeout(300)
    pg.fill("#plat-answer", "C")
    pg.fill("#plat-note", "期末考试平台反馈")
    pg.get_by_role("button", name="确认这是平台公布的答案，采用").click()
    pg.wait_for_timeout(700)
    step("平台答案保存并标记最高优先级", "平台答案已确认" in pg.locator(".sheet").inner_text() or "已采用" in pg.locator(".sheet").inner_text(), pg.locator(".sheet").inner_text()[:120].replace("\n", " "))
    pg.locator(".sheet button[aria-label=关闭]").click()

    # ---------- 批量核查（题目少时用 3 题） ----------
    pg.get_by_role("button", name="批量核查答案").click()
    pg.wait_for_timeout(400)
    pg.fill("#batch-limit", "2")
    pg.get_by_role("button", name="开始批量核查（2 题）").click()
    pg.wait_for_timeout(4000)
    batch_text = pg.locator(".sheet").inner_text()
    step("批量核查完成并显示进度/日志", "批量核查结束" in pg.locator("body").inner_text() or pg.locator(".verify-source").count() >= 1, batch_text[:100].replace("\n", " "))
    pg.locator(".sheet button[aria-label=关闭]").click()

    # ---------- 备份完整性 ----------
    pg.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click()
    pg.wait_for_timeout(600)
    with pg.expect_download(timeout=15000) as dl:
        pg.get_by_role("button", name="导出全部数据").click()
    path = os.path.join(r"D:\期末练习", "_v060_backup.json")
    dl.value.save_as(path)
    data = json.load(open(path, encoding="utf-8"))
    step("导出备份为 v3 且含新数据", data.get("version") == 3 and len(data.get("courses", [])) >= 8 and len(data.get("questions", [])) >= 2072 and len(data.get("exams", [])) >= 1 and len(data.get("verifications", [])) >= 2 and len(data.get("platformAnswers", [])) >= 1,
         f"courses={len(data.get('courses',[]))} q={len(data.get('questions',[]))} exams={len(data.get('exams',[]))} ver={len(data.get('verifications',[]))} plat={len(data.get('platformAnswers',[]))}")

    step("无页面 JS 报错", len(errs) == 0, errs[:2])

    # 学生端数据不被破坏：题库仍 2072（考试/核查不删题）
    home_txt = pg.locator(".stats-grid").inner_text()
    step("核查/考试后题库仍 8 门 2072 题", "8" in home_txt and "2072" in home_txt, home_txt.replace("\n", " ")[:60])

    b.close()

ok = sum(1 for _, o in results if o)
print(f"\n===== 总计 {ok}/{len(results)} 通过 =====")
if ok != len(results):
    sys.exit(1)
