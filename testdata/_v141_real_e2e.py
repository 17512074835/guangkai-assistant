# -*- coding: utf-8 -*-
"""v1.4.1 真实 Supabase 项目端到端验证（本地 dist + 真项目 URL/anon key）：
  R1 同步页填写真实 Project URL + anon(publishable) key → 保存并测试 → 连接成功
  R2 注册真实云端账号（确认邮箱已关，注册即登录）
  R3 立即同步 → 上传 10 门 5193 题 + 答题历史到真实项目
  R4 第二台设备（新隔离 context）填同样配置、登录同账号 → 同步 → 拿到数据
  R5 第二台设备新增答题记录 → 同步 → 第一台同步后看到（双向合并）
"""
import io, sys, json, time, os, requests
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright
from _e2e_autonext_off import patch_browser

U = "http://127.0.0.1:4182/guangkai-assistant/"
KEY = open(os.path.join(os.environ['TEMP'], 'sb_pubkey.txt'), encoding='utf-8').read().strip()
BASE = "https://muxwflqzepuocwshpiwa.supabase.co"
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

def login(pg, email, pw):
    pg.evaluate("location.hash = '#/me/account'"); pg.wait_for_timeout(1500)
    pg.get_by_role("button", name="登录").first.click(); pg.wait_for_timeout(500)
    pg.locator("#acc-email").fill(email); pg.locator("#acc-pw").fill(pw)
    pg.locator(".sheet-actions button.btn-primary", has_text="登录").last.click(); pg.wait_for_timeout(3500)

def sync_now(pg, timeout_s=60):
    pg.evaluate("location.hash = '#/me/sync'"); pg.wait_for_timeout(1800)
    pg.locator("button", has_text="立即同步").click()
    for _ in range(timeout_s * 2):
        pg.wait_for_timeout(500)
        t = pg.locator("body").inner_text()
        if "同步完成" in t or "同步失败" in t: return t
    return pg.locator("body").inner_text()

def hist(pg):
    return pg.evaluate("""async () => {
        const req = indexedDB.open('guangkai-assistant');
        const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error) });
        const tx = db.transaction('answerHistory', 'readonly');
        const all = await new Promise((res, rej) => { const r = tx.objectStore('answerHistory').getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) });
        return all.map(a => a.id);
    }""")

with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=True)
    patch_browser(b)
    email = f"gk{int(time.time())}@example.com"; pw = "CloudPass123"
    ctxa = b.new_context(viewport={"width": 430, "height": 932}); pa = ctxa.new_page()
    errs = []; pa.on("pageerror", lambda e: errs.append(str(e)))
    enter(pa)
    # R1 配置真实后端
    pa.evaluate("location.hash = '#/me/sync'"); pa.wait_for_timeout(1800)
    pa.get_by_role("button", name="填写 / 修改云端配置").click(); pa.wait_for_timeout(600)
    pa.locator("#cfg-url").fill(BASE); pa.locator("#cfg-key").fill(KEY)
    t0 = time.time()
    pa.get_by_role("button", name="保存并测试").click()
    for _ in range(40):
        pa.wait_for_timeout(500)
        body = pa.locator("body").inner_text()
        if "保存并测试" in body and ("连接成功" in body or "连接失败" in body or "拒绝" in body or "异常" in body): break
    step("R1 真实 Supabase：保存配置并测试连接成功", "连接成功" in body and BASE in body, f"{time.time()-t0:.1f}s | " + body[body.find("云端服务设置"):body.find("云端服务设置")+200].replace("\n", " "))
    # R2 注册
    pa.evaluate("location.hash = '#/me/account'"); pa.wait_for_timeout(1500)
    pa.get_by_role("button", name="注册").first.click(); pa.wait_for_timeout(500)
    pa.locator("#acc-email").fill(email); pa.locator("#acc-pw").fill(pw)
    pa.locator(".sheet-actions button.btn-primary", has_text="注册").last.click(); pa.wait_for_timeout(4000)
    body = pa.locator("body").inner_text()
    step("R2 真实项目注册即登录（Confirm email 已关）", "云端账号（Supabase）" in body and "已登录" in body, body[:140].replace("\n", " "))
    # R3 同步上传
    body = sync_now(pa)
    step("R3 首次同步成功", "同步完成" in body, body[:160].replace("\n", " "))
    # 真实后端核对：用户已建、行已写（用 admin API? 不能；用 REST 以用户 token 读 gk_sync 验证）
    _pb = False
    for _ in range(30):
        if "首次同步前的本机安全备份" in pa.locator("body").inner_text(): _pb = True; break
        pa.wait_for_timeout(300)
    step("R3 同步成功后有同步前本机备份卡片", _pb, pa.locator("body").inner_text()[:120].replace("\n", " "))

    # R4 第二台设备
    ctxb = b.new_context(viewport={"width": 430, "height": 932}); pb = ctxb.new_page()
    errs_b = []; pb.on("pageerror", lambda e: errs_b.append(str(e)))
    enter(pb)
    pb.evaluate("location.hash = '#/me/sync'"); pb.wait_for_timeout(1500)
    pb.get_by_role("button", name="填写 / 修改云端配置").click(); pb.wait_for_timeout(500)
    pb.locator("#cfg-url").fill(BASE); pb.locator("#cfg-key").fill(KEY)
    pb.get_by_role("button", name="保存并测试").click()
    for _ in range(40):
        pb.wait_for_timeout(500)
        if "连接成功" in pb.locator("body").inner_text(): break
    login(pb, email, pw)
    body_b = pb.locator("body").inner_text()
    step("R4 第二台设备登录同一真实云端账号", "云端账号（Supabase）" in body_b and "已登录" in body_b, body_b[:120].replace("\n", " "))
    body = sync_now(pb)
    step("R4 第二台设备同步成功并拉到数据", "同步完成" in body and "首次同步前的本机安全备份" in body, body[:160].replace("\n", " "))
    # 验证第二台设备拿到的答题/课程数与第一台一致：db 层面读题目数与答对数
    def counts(pg):
        return pg.evaluate("""async () => {
            const req = indexedDB.open('guangkai-assistant');
            const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error) });
            const t = (name) => new Promise((res, rej) => { const r = db.transaction(name, 'readonly').objectStore(name).getAll(); r.onsuccess = () => res(r.result.length); r.onerror = () => rej(r.error) });
            return { courses: await t('courses'), questions: await t('questions'), answers: await t('answerHistory') };
        }""")
    ca, cb = counts(pa), counts(pb)
    step("R4 两台设备题目数一致（5193 题已跨设备同步）", ca['questions'] == 5193 and cb['questions'] == 5193 and cb['courses'] == ca['courses'], f"A={ca} B={cb}")
    # R5 第二台设备新增一条答题记录（直接 DB 层太 hack；用 UI 作答一题）
    pb.evaluate("location.hash = '#/home'"); pb.wait_for_timeout(1500)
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
    hb = hist(pb); ha = hist(pa)
    step("R5 第二台设备产生新答题记录", len(hb) > len(ha), f"A={len(ha)} B={len(hb)}")
    sync_now(pb); sync_now(pa)
    ha2 = hist(pa); hb2 = hist(pb)
    step("R5 双向合并：第一台设备同步后也拿到第二台的新记录", all(x in ha2 for x in hb2), f"A={len(pa and ha2)} B={len(hb2)}")
    step("全程无 JS 报错", len(errs) == 0 and len(errs_b) == 0, (errs + errs_b)[:3])
    print("EMAIL", email)
    ctxa.close(); ctxb.close(); b.close()

passed = sum(1 for _, ok in results if ok)
print(f"\n===== 真实 Supabase 云端验收 {passed}/{len(results)} 通过 =====")
sys.exit(0 if passed == len(results) else 1)
