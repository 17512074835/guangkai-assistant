# -*- coding: utf-8 -*-
"""v1.2.3 端到端：首页品牌顶栏（无内部 id）、title-chest 不再显示英文、10 门 3164 题载入、增量同步、五页面统一、多端。"""
import io, sys
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright

U = "http://127.0.0.1:4182/guangkai-assistant/"
results = []
def step(name, ok, detail=""):
    results.append((name, ok)); print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:130] if detail else ""), flush=True)

def enter(pg):
    pg.goto(U, wait_until="domcontentloaded", timeout=60000); pg.wait_for_timeout(5000)
    for _ in range(40):
        if pg.locator(".welcome-page, .home-focus, .app-shell").count(): break
        pg.wait_for_timeout(400)
    if pg.locator(".welcome-page").count():
        pg.locator("button", has_text="先直接体验").click(); pg.wait_for_timeout(1500)
    for _ in range(60):
        if "3164" in pg.locator("body").inner_text(): break
        pg.wait_for_timeout(500)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True, executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    enter(pg)
    body = pg.locator("body").inner_text()
    step("首次打开欢迎页：10 门 3164 题", "3164" in body and "10" in body, body[:90].replace("\n", " | "))
    step("首页无 title-chest / 内部英文 id", "title-chest" not in body and "title-default" not in body and "frame-star" not in body)
    # 品牌顶栏
    step("首页左上角是品牌 Logo + 广开智能答题助手", pg.locator(".home-brand-logo").count() == 1 and "广开智能答题助手" in pg.locator(".home-brand-name").inner_text(), pg.locator(".home-brand").inner_text().replace("\n", " | ")[:60])
    step("首页顶部保留消息/积分/设置/头像入口", pg.locator(".home-top-right .home-user-mini").count() == 1 and pg.locator(".home-top-right .home-coins").count() == 1 and pg.locator(".home-top-right .icon-btn").count() >= 2)
    pg.screenshot(path=r"D:\期末练习\v123_home.png")
    # 首页数据
    step("首页统计 3164 题里找题", "3164 题里找题" in pg.locator("body").inner_text())
    # 五个一级页面
    tabs = ["学习", "冒险", "成长", "我的", "首页"]
    ok = True
    for t in tabs:
        pg.locator("nav.tabbar button", has_text=t).click(); pg.wait_for_timeout(1200)
        if t == "首页": ok &= pg.locator(".home-focus").count() == 1 and pg.locator(".home-brand-name").count() == 1
        elif t == "学习" or t == "成长": ok &= pg.locator(".hub-page h1").count() == 1
        elif t == "冒险": ok &= pg.locator(".adv-hub h1").count() == 1
        else: ok &= pg.locator(".me-center").count() == 1
    step("五个一级页面切换正常且标题统一存在", ok)
    # 检查五页 h1 字号一致（学习/冒险/成长）
    sizes = {}
    for t in ["学习", "冒险", "成长"]:
        pg.locator("nav.tabbar button", has_text=t).click(); pg.wait_for_timeout(1000)
        sizes[t] = pg.evaluate("getComputedStyle(document.querySelector('.hub-page h1')).fontSize")
    step("学习/冒险/成长 一级页标题字号一致", len(set(sizes.values())) == 1, sizes)
    # 图标无英文/缺失
    pg.locator("nav.tabbar button", has_text="学习").click(); pg.wait_for_timeout(1000)
    txt = pg.locator("body").inner_text()
    bad_words = ["title-chest", "undefined", "NaN", "icon:", "sparkles", "bookx"]
    step("学习页无英文内部标识/undefined/NaN", all(w not in txt for w in bad_words))
    # 称号切换：把 title-chest 设为当前称号（模拟宝箱开出）→ 首页显示「天选开箱人」而不是 title-chest
    pg.evaluate("""async () => { await new Promise((resolve) => { const req = indexedDB.open('guangkai-assistant'); req.onsuccess = () => { const db = req.result; const tx = db.transaction(['adventureMeta'], 'readwrite'); const st = tx.objectStore('adventureMeta'); const r = st.get('dress-profile'); r.onsuccess = () => { const cur = r.result ? r.result.value : { avatarFrame: 'frame-default', background: 'bg-default', title: 'title-default', petSkin: 'classic', owned: [], showcase: [] }; cur.title = 'title-chest'; cur.owned = Array.from(new Set([...(cur.owned||[]), 'title-chest'])); st.put({ key: 'dress-profile', value: cur }); }; tx.oncomplete = resolve; tx.onerror = resolve; }; req.onerror = resolve; }); }""")
    pg.wait_for_timeout(300)
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(4000)
    pg.locator("nav.tabbar button", has_text="首页").click(); pg.wait_for_timeout(1200)
    body = pg.locator("body").inner_text()
    step("title-chest 作为称号时首页显示中文「天选开箱人」（不再显示英文 id）", "天选开箱人" in body and "title-chest" not in body, pg.locator(".home-brand-sub").inner_text()[:50])
    # 装扮页同样不显示英文 id
    pg.evaluate("() => { location.hash = '#/adventure/dress' }"); pg.wait_for_timeout(1500)
    dbody = pg.locator("body").inner_text()
    step("装扮页称号也显示中文，不泄露内部 id", "天选开箱人" in dbody and "title-chest" not in dbody, "title-chest" in dbody)
    # 模拟老用户：删掉形势与政策课程 + 删掉内置标记 → 刷新后自动补齐
    res = pg.evaluate("""async () => { return await new Promise((resolve) => { const req = indexedDB.open('guangkai-assistant'); req.onsuccess = () => { const db = req.result; let removedC = 0, removedQ = 0; const tx = db.transaction(['courses', 'questions'], 'readwrite'); const cs = tx.objectStore('courses'); const qs = tx.objectStore('questions'); let cid = null; cs.openCursor().onsuccess = (e) => { const c = e.target.result; if (c) { if (c.value.name === '形势与政策') { cid = c.value.id; cs.delete(c.key); removedC++; } c.continue(); } }; const qcur = qs.openCursor(); qcur.onsuccess = (e) => { const q = e.target.result; if (q) { if (q.value.source === 'PDF：形势与政策（专）.pdf') { qs.delete(q.key); removedQ++; } q.continue(); } }; tx.oncomplete = () => resolve({ removedC, removedQ }); tx.onerror = () => resolve({ err: String(tx.error) }); }; req.onerror = () => resolve({ err: 'open' }); }); }""")
    print("   removed for old-user sim:", res, flush=True)
    pg.evaluate("localStorage.removeItem('gk-builtin-bank-v123'); localStorage.setItem('gk-builtin-autoloaded', '1')")
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(5000)
    pg.locator("nav.tabbar button", has_text="首页").click(); pg.wait_for_timeout(1500)
    for _ in range(30):
        if "3164" in pg.locator("body").inner_text(): break
        pg.wait_for_timeout(700)
    step("老用户自动补齐「形势与政策」并回到 10 门 3164 题", "3164" in pg.locator("body").inner_text() and "3164 题里找题" in pg.locator("body").inner_text(), pg.locator("body").inner_text()[:80].replace("\n", " | "))
    # 新课程可进入
    pg.locator("nav.tabbar button", has_text="学习").click(); pg.wait_for_timeout(900)
    pg.locator(".hub-item", has_text="全部课程").click(); pg.wait_for_timeout(1200)
    body = pg.locator("body").inner_text()
    step("课程中心出现形势与政策（第 10 门）", "形势与政策" in body and pg.locator(".course-card").count() >= 10, pg.locator(".course-card").count())
    step("无 JS 报错", len(errs) == 0, errs[:2])
    # 多端
    for (w, h, label) in [(375, 667, "手机 375"), (1024, 1366, "iPad 1024"), (1440, 900, "桌面 1440")]:
        c2 = b.new_context(viewport={"width": w, "height": h}, is_mobile=(w < 500), has_touch=(w < 500))
        pg2 = c2.new_page(); enter(pg2)
        overflow = pg2.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
        step(f"{label} 首页无横向溢出", not overflow)
        step(f"{label} 首页品牌顶栏可见", pg2.locator(".home-brand-name").is_visible() and "广开智能答题助手" in pg2.locator(".home-brand-name").inner_text())
        if w >= 820: pg2.locator(".side-nav nav button", has_text="冒险").click(); pg2.wait_for_timeout(1000)
        else: pg2.locator("nav.tabbar button", has_text="冒险").click(); pg2.wait_for_timeout(1000)
        step(f"{label} 冒险页无溢出", not pg2.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
        c2.close()
    b.close()

ok = sum(1 for _, o in results if o)
print(f"\n===== 总计 {ok}/{len(results)} 通过 =====")
if ok != len(results): sys.exit(1)
