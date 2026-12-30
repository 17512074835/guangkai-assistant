# -*- coding: utf-8 -*-
"""v1.6.0 E2E：课程标星 / 全部题一次刷完 / 保留进度 / 答题卡 / 背题模式 / 进度统计 / 收藏题目 / 模拟考得分
  T1 三门重点课（客户服务管理 / 财务管理 / 人力资源）启动自动标星并置顶
  T2 点非重点课 供应链管理 → 第 1 / 486 题（全部题，不是 50）
  T3 答第 1 题后自动到第 2 题；退出后选科目页出现「继续上次」；再点同一门课恢复第 2 题
  T4 答题卡：网格=全部题数，已答格显示错，点格子可跳题；「只看没做的」只剩没做的
  T5 背题模式：直接显示正确答案，不判分
  T6 题目收藏切换 ☆→★
  T7 选科目页显示 已答 x / 正确率
  T8 模拟考结果页显示「得分」「满分 100」
  T9 全程无 JS 报错
"""
import io, sys, re
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")
from playwright.sync_api import sync_playwright

U = "http://127.0.0.1:4182/guangkai-assistant/"
results = []
def step(name, ok, detail=""):
    results.append((name, ok)); print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:200] if detail else ""), flush=True)

def enter(pg):
    pg.goto(U, wait_until="domcontentloaded", timeout=60000); pg.wait_for_timeout(3500)
    for _ in range(30):
        if pg.locator(".welcome-page, .home-focus").count(): break
        pg.wait_for_timeout(300)
    if pg.locator("button", has_text="先直接体验").count():
        pg.locator("button", has_text="先直接体验").click(); pg.wait_for_timeout(1200)
    for _ in range(60):
        if "5193" in pg.locator("body").inner_text(): break
        pg.wait_for_timeout(400)

with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=True)
    ctx = b.new_context(viewport={"width": 430, "height": 932})
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    enter(pg)

    # T1：重点课标星置顶
    pg.locator(".home-go-btn").click(); pg.wait_for_timeout(1800)
    names = pg.evaluate("Array.from(document.querySelectorAll('.subj-card .subj-name')).map(e=>e.textContent.trim())")
    top3 = [n.replace("★ ", "") for n in names[:3]]
    step("T1 三门重点课自动标星并排在最前", set(top3) == {"客户服务管理", "财务管理", "人力资源"} and all(n.startswith("★") for n in names[:3]), names[:4])

    # T2：点非重点课 → 全部题
    pg.locator(".subj-card", has_text="供应链管理").locator("button[type=button]").last.click()
    for _ in range(50):
        pg.wait_for_timeout(400)
        if pg.locator(".q-card").count() >= 1: break
    def qn():
        m = re.search(r"第\s*(\d+)\s*/\s*(\d+)\s*题", pg.locator("body").inner_text())
        return (int(m.group(1)), int(m.group(2))) if m else (-1, -1)
    n = qn()
    step("T2 正常刷题=这门课全部题（供应链管理 第 1 / 486）", n == (1, 486), n)
    step("T2 有答题卡 / 背题模式 / 收藏题目 入口", all(x in pg.locator("body").inner_text() for x in ["答题卡", "背题", "收藏题目"]))

    # T3：答第 1 题 → 自动到第 2 题 → 退出 → 继续上次 → 恢复第 2 题
    pg.locator(".q-card .option").first.click(); pg.wait_for_timeout(2500)
    step("T3 答第 1 题后自动跳到第 2 题", qn() == (2, 486), qn())
    pg.locator(".back-btn", has_text="结束本轮").click(); pg.wait_for_timeout(1200)
    if pg.locator(".subj-card").count() == 0:
        pg.evaluate("location.hash = '#/learn/practice'"); pg.wait_for_timeout(1500)
    body = pg.locator("body").inner_text()
    step("T3 退出后选科目页出现「继续上次」", "继续上次" in body, [x for x in body.split("\n") if "继续上次" in x][:1])
    step("T7 选科目页显示进度（已答 x / 正确率）", ("已答 1" in body and ("正确率" in body)) or ("进行中 1/486" in body), [x for x in body.split("\n") if "供应链管理" in x][:1])
    pg.locator(".subj-card", has_text="供应链管理").locator("button[type=button]").last.click()
    for _ in range(50):
        pg.wait_for_timeout(400)
        if pg.locator(".q-card").count() >= 1: break
    step("T3 再进同一门课恢复第 2 题（进度保留）", qn() == (2, 486), qn())

    # T4：答题卡
    pg.locator(".q-toolbar button", has_text="答题卡").click(); pg.wait_for_timeout(500)
    cells = pg.locator(".as-cell").count()
    first_cls = pg.evaluate("document.querySelector('.as-cell').className")
    step("T4 答题卡网格显示全部 486 题且已答题为错(红)", cells == 486 and "wrong" in first_cls, f"{cells} {first_cls}")
    pg.locator(".overlay input[type=checkbox]").check(); pg.wait_for_timeout(400)
    step("T4 「只看没做的」只剩没做的 485 题", pg.locator(".as-cell").count() == 485, pg.locator(".as-cell").count())
    pg.locator(".overlay .as-cell", has_text="3").first.click(); pg.wait_for_timeout(600)
    step("T4 点答题卡格子跳到第 3 题", qn() == (3, 486), qn())

    # T5：背题模式
    pg.locator(".q-toolbar button", has_text="背题").click(); pg.wait_for_timeout(800)
    t = pg.locator("body").inner_text()
    step("T5 背题模式直接显示正确答案", "背题模式" in t and "正确答案" in t, [x for x in t.split("\n") if "正确答案" in x][:1])
    pg.locator(".q-toolbar button", has_text="背题").click(); pg.wait_for_timeout(500)

    # T6：收藏题目
    favbtn = pg.locator(".q-head button", has_text="收藏题目")
    if favbtn.count() == 0:
        favbtn = pg.locator(".q-head button").first
    favtxt0 = favbtn.inner_text()
    favbtn.click(); pg.wait_for_timeout(700)
    favtxt1 = pg.locator(".q-head button").first.inner_text()
    step("T6 收藏题目 ☆→★", ("已收藏" in favtxt1) != ("已收藏" in favtxt0), favtxt0 + " -> " + favtxt1)

    # T8：模拟考得分
    pg.evaluate("location.hash = '#/learn/exam'"); pg.wait_for_timeout(1500)
    pg.locator("#exam-course").select_option(index=1); pg.wait_for_timeout(500)
    pg.locator("#exam-count").fill("2")
    pg.locator("button", has_text="开始模拟考试").click(); pg.wait_for_timeout(2000)
    # answer 1 question then submit
    if pg.locator(".q-card .option").count() > 0:
        pg.locator(".q-card .option").first.click(); pg.wait_for_timeout(400)
    sub = pg.locator("button", has_text="交卷")
    if sub.count(): sub.first.click(); pg.wait_for_timeout(600)
    for _ in range(10):
        c = pg.locator("button", has_text="确认交卷")
        if c.count(): c.first.click(); break
        pg.wait_for_timeout(400)
    pg.wait_for_timeout(2000)
    t = pg.locator("body").inner_text()
    step("T8 模拟考结果页显示百分制得分（满分 100）", "得分" in t and "满分 100" in t, [x for x in t.split("\n") if "满分" in x or "得分" in x][:2])
    step("T9 全程无 JS 报错", len(errs) == 0, errs[:2])
    ctx.close(); b.close()

passed = sum(1 for _, ok in results if ok)
print(f"\n===== v1.6.0 验收 {passed}/{len(results)} 通过 =====")
sys.exit(0 if passed == len(results) else 1)
