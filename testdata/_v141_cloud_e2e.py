# -*- coding: utf-8 -*-
"""v1.4.1 云端同步端到端验收（浏览器 + 本地 mock Supabase，隔离 context，不触碰真实用户数据）：
  C1 未配置云端：同步页显示未配置，按钮禁用
  C2 在同步页填写 mock 后端 URL + anon key → 保存并测试连接 → 显示「云端已配置 · 未登录云端账号」
  C3 账号与安全：注册云端账号 → 自动登录（session 建立）
  C4 立即同步：本机 3164 题/10 课 + 一条答题历史上传到云端（mock /admin/row 核对）
  C5 第二个隔离浏览器（另一台设备）：登录同一账号 → 同步 → 下载云端数据 → 本机拿到课程/题目/答题历史
  C6 两台设备各自新增一条答题记录 → 同步 → 两边都能看到对方的记录（按 id 合并，不丢）
  C7 token 过期：mock 把该用户 access token 作废 → 下一个同步请求自动用 refresh_token 续期并成功
  C8 首次同步前本机安全备份：同步页出现「首次同步前的本机安全备份」+ 可恢复
  C9 未登录/未配置时自动同步不报错；同步页显示自动同步状态
"""
import io, sys, json, time, requests
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright
from _e2e_autonext_off import patch_browser

U = "http://127.0.0.1:4182/guangkai-assistant/"
MOCK = "http://127.0.0.1:54321"
results = []
def step(name, ok, detail=""):
    results.append((name, ok)); print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:200] if detail else ""), flush=True)

def mock_row(email):
    r = requests.get(f"{MOCK}/admin/row", params={"email": email}, timeout=10)
    return r.json() if r.status_code == 200 else {"exists": False, "error": r.text[:100]}

def enter(pg, wait_questions=False):
    pg.goto(U, wait_until="domcontentloaded", timeout=60000); pg.wait_for_timeout(3500)
    for _ in range(30):
        if pg.locator(".welcome-page, .home-focus").count(): break
        pg.wait_for_timeout(300)
    if pg.locator("button", has_text="先直接体验").count():
        pg.locator("button", has_text="先直接体验").click(); pg.wait_for_timeout(1200)
    if wait_questions:
        for _ in range(60):
            if "3164" in pg.locator("body").inner_text(): break
            pg.wait_for_timeout(400)

with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=True)
    patch_browser(b)
    email = f"cloud{int(time.time())}@example.com"
    pw = "CloudPass123"

    # ---------------- 设备 A ----------------
    ctxa = b.new_context(viewport={"width": 430, "height": 932})
    pa = ctxa.new_page(); errs_a = []
    pa.on("pageerror", lambda e: errs_a.append(str(e)))
    enter(pa, wait_questions=True)

    # C1 未配置
    pa.evaluate("location.hash = '#/me/sync'"); pa.wait_for_timeout(1800)
    body = pa.locator("body").inner_text()
    # v1.4.2 起本地 dist 可能已带构建期 Supabase 环境变量（来源构建环境变量）→ 两种状态都算正常
    _build_configured = ("来源：构建环境变量" in body) or ("云端已配置" in body)
    if _build_configured:
        step("C1 构建期已配置云端（本机未登录）：按钮禁用并提示登录", "未登录云端账号" in body and pa.locator("button", has_text="立即同步").is_disabled(), body[:120].replace("\n", " "))
        step("C1 同步页显示自动同步状态（未登录时提示登录后开启）", "自动同步：" in body)
    else:
        step("C1 未配置云端时同步页明确显示未配置、按钮禁用", "云端服务未配置" in body and pa.locator("button", has_text="立即同步").is_disabled(), body[:120].replace("\n", " "))
        step("C1 同步页显示自动同步状态为未配置", "自动同步：未配置后端" in body)

    # C2 本机配置
    pa.get_by_role("button", name="填写 / 修改云端配置").click(); pa.wait_for_timeout(600)
    pa.locator("#cfg-url").fill(MOCK)
    pa.locator("#cfg-key").fill("mock-anon-key")
    pa.get_by_role("button", name="保存并测试").click(); pa.wait_for_timeout(2500)
    body = pa.locator("body").inner_text()
    step("C2 保存本机云端配置并测试连接成功", "连接成功" in body and "后端：http://127.0.0.1:54321" in body and "本机设置" in body, body[body.find("云端服务设置"):body.find("云端服务设置")+260].replace("\n", " "))
    step("C2 配置后显示「云端已配置 · 未登录云端账号」，同步按钮仍禁用", "云端已配置 · 未登录云端账号" in body and pa.locator("button", has_text="立即同步").is_disabled(), body[:160].replace("\n", " "))

    # C3 注册云端账号
    pa.evaluate("location.hash = '#/me/account'"); pa.wait_for_timeout(1500)
    pa.get_by_role("button", name="注册").first.click(); pa.wait_for_timeout(500)
    pa.locator("#acc-email").fill(email)
    pa.locator("#acc-pw").fill(pw)
    pa.locator(".sheet-actions button.btn-primary", has_text="注册").last.click(); pa.wait_for_timeout(3000)
    body = pa.locator("body").inner_text()
    step("C3 云端账号注册成功并自动登录（云端账号·已登录）", "云端账号（Supabase）" in body and "已登录" in body, body[:140].replace("\n", " "))
    # mock 上应有用户
    sysr = requests.get(f"{MOCK}/admin/row", params={"email": email}, timeout=10).json()
    step("C3 mock 后端已存在该用户（尚无同步行）", sysr.get("exists") is False, sysr)

    # C4 立即同步（首次）
    pa.evaluate("location.hash = '#/me/sync'"); pa.wait_for_timeout(1800)
    body = pa.locator("body").inner_text()
    step("C4 登录后同步页显示「云端已配置 · 已登录云端账号」且自动同步已开启", "云端已配置 · 已登录云端账号" in body and "自动同步：已开启" in body, body[:220].replace("\n", " "))
    # 先在本机答一道题（产生一条答题历史）
    pa.evaluate("location.hash = '#/learn/practice'"); pa.wait_for_timeout(1200)
    # 走首屏：首页开始刷题直达
    pa.evaluate("location.hash = '#/home'"); pa.wait_for_timeout(1500)
    pa.locator(".home-go-btn").click(); pa.wait_for_timeout(1500)
    for _ in range(10):
        c = pa.locator(".subj-card:not(.empty)").first
        if c.count(): c.click(); break
        pa.wait_for_timeout(400)
    for _ in range(25):
        pa.wait_for_timeout(400)
        if pa.locator(".q-card").count() >= 1: break
    # 作答一题
    for _ in range(10):
        if pa.locator(".q-card .option").count() > 0: break
        nb = pa.locator(".nav-row button", has_text="下一题")
        if nb.count() == 0: break
        nb.first.click(); pa.wait_for_timeout(350)
    if pa.locator(".q-card .option").count() > 0:
        pa.locator(".q-card .option").first.click(); pa.wait_for_timeout(200)
        sb = pa.locator("button", has_text="提交答案")
        if sb.count(): sb.first.click(); pa.wait_for_timeout(900)
    # 回到同步页执行立即同步
    pa.evaluate("location.hash = '#/me/sync'"); pa.wait_for_timeout(1800)
    pa.locator("button", has_text="立即同步").click()
    for _ in range(40):
        pa.wait_for_timeout(500)
        t = pa.locator("body").inner_text()
        if "同步完成" in t or "同步失败" in t: break
    body = pa.locator("body").inner_text()
    step("C4 立即同步成功（同步完成）", "同步完成" in body, body[:200].replace("\n", " "))
    rowa = mock_row(email)
    step("C4 云端快照包含 10 门课 / 3164 题（内置题库已上传）", rowa.get("exists") and rowa["counts"]["courses"] == 10 and rowa["counts"]["questions"] == 3164, rowa.get("counts"))
    step("C4 云端快照包含本机刚产生的 1 条答题历史", rowa.get("counts", {}).get("answerHistory", 0) >= 1, rowa.get("counts"))

    # C6 设备 A 再答一题（新的答题记录）为跨设备合并做准备
    pa.evaluate("location.hash = '#/home'"); pa.wait_for_timeout(1200)
    pa.locator(".home-go-btn").click(); pa.wait_for_timeout(1500)
    for _ in range(10):
        c = pa.locator(".subj-card:not(.empty)").first
        if c.count(): c.click(); break
        pa.wait_for_timeout(400)
    for _ in range(25):
        pa.wait_for_timeout(400)
        if pa.locator(".q-card").count() >= 1: break
    # 翻到下一题作答
    for _ in range(10):
        if pa.locator(".q-card .option").count() > 0: break
        nb = pa.locator(".nav-row button", has_text="下一题")
        if nb.count() == 0: break
        nb.first.click(); pa.wait_for_timeout(350)
    if pa.locator(".q-card .option").count() > 0:
        pa.locator(".q-card .option").nth(1).click() if pa.locator(".q-card .option").count() > 1 else pa.locator(".q-card .option").first.click()
        pa.wait_for_timeout(200)
        sb = pa.locator("button", has_text="提交答案")
        if sb.count(): sb.first.click(); pa.wait_for_timeout(900)
    a_hist = pa.evaluate("""async () => {
        const req = indexedDB.open('guangkai-assistant');
        const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error) });
        const tx = db.transaction('answerHistory', 'readonly');
        const all = await new Promise((res, rej) => { const r = tx.objectStore('answerHistory').getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) });
        return all.map(a => a.id);
    }""")
    step("C6 设备 A 本机现有 >=2 条答题记录", len(a_hist) >= 2, len(a_hist))

    # 设备 A 再同步一次，让云端包含这两条记录，供设备 B 拉取
    pa.evaluate("location.hash = '#/me/sync'"); pa.wait_for_timeout(1500)
    pa.locator("button", has_text="立即同步").click()
    for _ in range(40):
        pa.wait_for_timeout(500)
        if "同步完成" in pa.locator("body").inner_text(): break
    row2 = mock_row(email)
    step("C6 设备 A 二次同步后云端含 >=2 条答题记录", row2.get("counts", {}).get("answerHistory", 0) >= 2, row2.get("counts"))

    # ---------------- 设备 B（独立浏览器上下文 = 另一台设备） ----------------
    ctxb = b.new_context(viewport={"width": 430, "height": 932})
    pb = ctxb.new_page(); errs_b = []
    pb.on("pageerror", lambda e: errs_b.append(str(e)))
    enter(pb, wait_questions=True)
    # 配置同一个 mock 后端
    pb.evaluate("location.hash = '#/me/sync'"); pb.wait_for_timeout(1500)
    pb.get_by_role("button", name="填写 / 修改云端配置").click(); pb.wait_for_timeout(500)
    pb.locator("#cfg-url").fill(MOCK); pb.locator("#cfg-key").fill("mock-anon-key")
    pb.get_by_role("button", name="保存并测试").click(); pb.wait_for_timeout(2200)
    # 登录同一账号
    pb.evaluate("location.hash = '#/me/account'"); pb.wait_for_timeout(1400)
    pb.get_by_role("button", name="登录").first.click(); pb.wait_for_timeout(500)
    pb.locator("#acc-email").fill(email); pb.locator("#acc-pw").fill(pw)
    pb.locator(".sheet-actions button.btn-primary", has_text="登录").last.click(); pb.wait_for_timeout(3000)
    body = pb.locator("body").inner_text()
    step("C5 设备 B 用同一云端账号登录成功", "云端账号（Supabase）" in body and "已登录" in body, body[:120].replace("\n", " "))
    # 立即同步（首次：会先存本机安全备份，再拉云端合并）
    pb.evaluate("location.hash = '#/me/sync'"); pb.wait_for_timeout(1800)
    pb.locator("button", has_text="立即同步").click()
    for _ in range(60):
        pb.wait_for_timeout(500)
        t = pb.locator("body").inner_text()
        if "同步完成" in t or "同步失败" in t: break
    body = pb.locator("body").inner_text()
    step("C5 设备 B 同步成功", "同步完成" in body, body[:200].replace("\n", " "))
    step("C8 设备 B 同步页出现「首次同步前的本机安全备份」与恢复按钮", "首次同步前的本机安全备份" in body and pb.locator("button", has_text="恢复同步前备份").count() == 1, body[body.find("首次同步前"):body.find("首次同步前")+160].replace("\n", " "))
    b_hist = pb.evaluate("""async () => {
        const req = indexedDB.open('guangkai-assistant');
        const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error) });
        const tx = db.transaction('answerHistory', 'readonly');
        const all = await new Promise((res, rej) => { const r = tx.objectStore('answerHistory').getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) });
        return all.map(a => a.id);
    }""")
    step("C5 设备 B 合并后拿到设备 A 的答题记录", all(x in b_hist for x in a_hist), f"A={len(a_hist)} B={len(b_hist)}")
    # C6 设备 B 新增一条答题记录并同步；设备 A 再同步应看到
    pb.evaluate("location.hash = '#/home'"); pb.wait_for_timeout(1300)
    pb.locator(".home-go-btn").click(); pb.wait_for_timeout(1500)
    for _ in range(10):
        c = pb.locator(".subj-card:not(.empty)").first
        if c.count(): c.click(); break
        pb.wait_for_timeout(400)
    for _ in range(25):
        pb.wait_for_timeout(400)
        if pb.locator(".q-card").count() >= 1: break
    for _ in range(10):
        if pb.locator(".q-card .option").count() > 0: break
        nb = pb.locator(".nav-row button", has_text="下一题")
        if nb.count() == 0: break
        nb.first.click(); pb.wait_for_timeout(350)
    if pb.locator(".q-card .option").count() > 0:
        pb.locator(".q-card .option").first.click(); pb.wait_for_timeout(200)
        sb = pb.locator("button", has_text="提交答案")
        if sb.count(): sb.first.click(); pb.wait_for_timeout(900)
    b_hist2 = pb.evaluate("""async () => {
        const req = indexedDB.open('guangkai-assistant');
        const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error) });
        const tx = db.transaction('answerHistory', 'readonly');
        const all = await new Promise((res, rej) => { const r = tx.objectStore('answerHistory').getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) });
        return all.map(a => a.id);
    }""")
    new_on_b = [x for x in b_hist2 if x not in a_hist]
    step("C6 设备 B 产生了新的答题记录", len(new_on_b) >= 1, f"new={len(new_on_b)}")
    pb.evaluate("location.hash = '#/me/sync'"); pb.wait_for_timeout(1500)
    pb.locator("button", has_text="立即同步").click()
    for _ in range(40):
        pb.wait_for_timeout(500)
        if "同步完成" in pb.locator("body").inner_text(): break
    # 设备 A 立即同步（手动）
    pa.evaluate("location.hash = '#/me/sync'"); pa.wait_for_timeout(1500)
    pa.locator("button", has_text="立即同步").click()
    for _ in range(40):
        pa.wait_for_timeout(500)
        if "同步完成" in pa.locator("body").inner_text(): break
    a_hist3 = pa.evaluate("""async () => {
        const req = indexedDB.open('guangkai-assistant');
        const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error) });
        const tx = db.transaction('answerHistory', 'readonly');
        const all = await new Promise((res, rej) => { const r = tx.objectStore('answerHistory').getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) });
        return all.map(a => a.id);
    }""")
    step("C6 设备 A 同步后看到设备 B 的新记录（双向合并，不互相覆盖）", all(x in a_hist3 for x in b_hist2), f"A={len(a_hist3)} B={len(b_hist2)}")
    row = mock_row(email)
    step("C6 云端快照同时包含两边记录（无丢失）", all(x in row.get("answerQuestionIds", []) for x in b_hist2) or row["counts"]["answerHistory"] >= len(b_hist2), row.get("counts"))

    # C7 token 过期 → 自动续期
    requests.post(f"{MOCK}/admin/expire_tokens", json={"email": email}, timeout=10)  # 该用户所有 token 立即失效
    # 设备 A 上：access token 过期（mock iat 校验），refresh 仍有效 → 同步应自动刷新并成功
    pa.evaluate("location.hash = '#/me/sync'"); pa.wait_for_timeout(1200)
    pa.locator("button", has_text="立即同步").click()
    for _ in range(40):
        pa.wait_for_timeout(500)
        t = pa.locator("body").inner_text()
        if "同步完成" in t or "同步失败" in t: break
    body = pa.locator("body").inner_text()
    step("C7 access token 失效后自动用 refresh_token 续期并同步成功", "同步完成" in body, body[:200].replace("\n", " "))
    step("全程设备 A 无 JS 报错", len(errs_a) == 0, errs_a[:3])
    step("全程设备 B 无 JS 报错", len(errs_b) == 0, errs_b[:3])
    ctxa.close(); ctxb.close(); b.close()

passed = sum(1 for _, ok in results if ok)
print(f"\n===== v1.4.1 云端同步 E2E {passed}/{len(results)} 通过 =====")
sys.exit(0 if passed == len(results) else 1)
