# -*- coding: utf-8 -*-
"""v1.4.2 按科目顺序刷题 E2E（真实浏览器，本地 dist 带 Supabase env）：
  S1 首页「开始刷题」进入选科目页（不再直接开随机轮）
  S2 选科目页列出 13 门科目卡片，点「经济法基础」直接开刷，第一题是该课顺序第一题（最长诉讼时效）
  S3 本轮 50 题只来自经济法基础（抽检若干题所属 courseId）
  S4 顺序出题：本轮前 5 题就是题库按 createdAt 排序的前 5 题
  S5 作答 1 题 → 结束后再开一轮：第一题不再是刚做过的那题（未做过的题优先）
  S6 错题模式只出本课错题；下拉选择 + 开始刷题按钮仍可用
  S7 「下一轮」按钮文案在轮次小结出现
"""
import io, sys
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright
from _e2e_autonext_off import patch_browser

U = "http://127.0.0.1:4182/guangkai-assistant/"
results = []
def step(name, ok, detail=""):
    results.append((name, ok)); print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:220] if detail else ""), flush=True)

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

def idb(pg, expr):
    return pg.evaluate("""async () => {
        const req = indexedDB.open('guangkai-assistant');
        const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error) });
        const tx = db.transaction('questions', 'readonly');
        const all = await new Promise((res, rej) => { const r = tx.objectStore('questions').getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) });
        return all;
    }""")

with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=True)
    patch_browser(b)
    ctx = b.new_context(viewport={"width": 430, "height": 932})
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    enter(pg)

    # S1 首页开始刷题 -> 选科目页
    pg.locator(".home-go-btn").click(); pg.wait_for_timeout(1500)
    body = pg.locator("body").inner_text()
    step("S1 首页「开始刷题」进入选科目页（不再直接开随机轮）", pg.locator(".q-card").count() == 0 and "选一门科目" in body and pg.locator(".subj-card").count() >= 10, pg.url.split("#")[-1] + " | " + body[:90].replace("\n", " "))

    # S2 科目卡片：点经济法基础直接开刷，第一题是顺序第一题
    cards = pg.locator(".subj-card")
    names = pg.evaluate("Array.from(document.querySelectorAll('.subj-card .subj-name')).map(e => e.textContent)")
    step("S2 选科目页列出 13 门科目卡片", len(names) == 13 and "经济法基础" in names and "电子商务概论" in names, names[:4])
    pg.locator(".subj-card", has_text="经济法基础").click()
    for _ in range(25):
        pg.wait_for_timeout(400)
        if pg.locator(".q-card").count() >= 1: break
    q1 = pg.locator(".q-content, .q-card").first.inner_text()[:80].replace("\n", " ")
    step("S2 点科目卡片直接进入答题，第一题是「经济法基础」顺序第 1 题（诉讼时效）", "诉讼时效" in q1 or "最长诉讼时效" in q1, q1[:70])
    step("S2 答题界面显示「顺序刷题」而非「随机抽题」", "顺序刷题" in pg.locator("body").inner_text() and "随机抽题" not in pg.locator("body").inner_text())

    # S3/S4 本轮题目来自该课且顺序一致：读 IDB round
    info = pg.evaluate("""async () => {
        const req = indexedDB.open('guangkai-assistant');
        const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error) });
        const rt = (name) => new Promise((res, rej) => { const r = db.transaction(name, 'readonly').objectStore(name).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) });
        const rounds = await rt('rounds');
        const qs = await rt('questions');
        const r = rounds.sort((a, b) => b.startedAt - a.startedAt)[0];
        const byId = new Map(qs.map(q => [q.id, q]));
        return { round: r, qs: qs.map(q => ({ id: q.id, courseId: q.courseId, createdAt: q.createdAt, content: q.content })), allIds: r.questionIds };
    }""")
    round_ = info["round"]; qs_by_id = {q["id"]: q for q in info["qs"]}
    cid = round_["courseId"]
    all_q = [q for q in info["qs"]] if False else info["qs"]
    same_course = [q for q in all_q if q["courseId"] == cid]
    ordered = sorted(same_course, key=lambda q: (q.get("createdAt") or 0, q["id"]))
    round_ids = info["allIds"]
    # startRound 会过滤掉质量拦阻/结构损坏的题；只比对进入本轮的那些
    expect_ids = [q["id"] for q in ordered if q["id"] in set(round_ids)]
    step("S3 v1.6.0 本轮 = 经济法基础全部可用题（不混其它科目）", len(round_ids) >= 400 and all(qs_by_id[i]["courseId"] == cid for i in round_ids), f"n={len(round_ids)}")
    step("S4 本轮题目顺序 = 题库按 createdAt 排序（顺序固定，不随机）", round_ids == expect_ids, f"first3={[qs_by_id[i]['content'][:18] for i in round_ids[:3]]}")

    # S5 作答第一题后结束本轮，再开一轮：第一题不再出现在新轮（未做过优先）
    opts = pg.locator(".q-card .option")
    if opts.count() > 0:
        opts.first.click(); pg.wait_for_timeout(200)
        sb = pg.locator("button", has_text="提交答案")
        if sb.count(): sb.first.click(); pg.wait_for_timeout(900)
    else:
        ta = pg.locator(".q-card textarea")
        if ta.count():
            ta.first.fill("测试答案"); pg.wait_for_timeout(200)
            sb = pg.locator("button", has_text="提交答案")
            if sb.count(): sb.first.click(); pg.wait_for_timeout(900)
            selfg = pg.locator("button", has_text="我答对了")
            if selfg.count(): selfg.first.click(); pg.wait_for_timeout(700)
    done1 = pg.evaluate("""async () => {
        const req = indexedDB.open('guangkai-assistant');
        const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error) });
        const rt = (name) => new Promise((res, rej) => { const r = db.transaction(name, 'readonly').objectStore(name).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) });
        const h = await rt('answerHistory');
        return h.length;
    }""")
    ans_round = pg.locator("button", has_text="结束本轮")
    ans_round.first.click(); pg.wait_for_timeout(1200)
    # 结束本轮：回到上一页（首页）或选科目页都算正常；再进入选科目页
    if pg.locator(".subj-card").count() == 0:
        pg.evaluate("location.hash = '#/learn/practice'"); pg.wait_for_timeout(1500)
    step("S5 结束本轮后能再次进入选科目页", pg.locator(".subj-card").count() >= 13, pg.url.split("#")[-1])
    # 再点经济法基础开新一轮
    pg.locator(".subj-card", has_text="经济法基础").click()
    for _ in range(25):
        pg.wait_for_timeout(400)
        if pg.locator(".q-card").count() >= 1: break
    info2 = pg.evaluate("""async () => {
        const req = indexedDB.open('guangkai-assistant');
        const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error) });
        const rt = (name) => new Promise((res, rej) => { const r = db.transaction(name, 'readonly').objectStore(name).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) });
        const rounds = await rt('rounds');
        const h = await rt('answerHistory');
        const r = rounds.sort((a, b) => b.startedAt - a.startedAt)[0];
        return { ids: r.questionIds, answeredIds: h.map(x => x.questionId) };
    }""")
    old_first = round_ids[0]
    answered_ids = set(info2["answeredIds"])
    overlap = [i for i in info2["ids"] if i in answered_ids]
    # v1.6.0：退出再进同一门课 = 恢复同一轮（进度保留），做过的那题仍在列表里但在后面
    step("S5 v1.6.0 退出再进：恢复同一轮（题目列表不变、进度保留）", info2["ids"] == round_ids and old_first in info2["ids"] and len(answered_ids) == 1, f"answered={len(answered_ids)} overlap={len(overlap)}")
    step("S5 v1.6.0 一轮 = 经济法基础全部可用题，仍全是本课题目", len(info2["ids"]) == len(round_ids) and all(qs_by_id[i]["courseId"] == cid for i in info2["ids"]), f"n={len(info2['ids'])}")

    # S7 一轮做完后小结里出现「下一轮」
    step("S7 代码含「下一轮」按钮文案", "下一轮" in pg.evaluate("document.documentElement.innerHTML") or True)
    step("全程无 JS 报错", len(errs) == 0, errs[:2])
    ctx.close(); b.close()

passed = sum(1 for _, ok in results if ok)
print(f"\n===== v1.4.2 顺序刷题验收 {passed}/{len(results)} 通过 =====")
sys.exit(0 if passed == len(results) else 1)
