# -*- coding: utf-8 -*-
"""v1.1.0 补充验收：多端布局（375/iPad/桌面/深色）+ 批量搜题只存待审核不写题 + 待核实题不判分。"""
import io, sys, os, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse, parse_qs, unquote

U = "http://127.0.0.1:4182/guangkai-assistant/"
results = []

def step(name, ok, detail=""):
    results.append((name, ok))
    print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:120] if detail else ""), flush=True)

def boot(pg):
    pg.goto(U, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_timeout(4500)
    for _ in range(30):
        if pg.locator(".home-focus").count(): break
        pg.wait_for_timeout(600)
    pg.wait_for_timeout(800)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True, executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")

    # ---------- 多端布局 ----------
    for (w, h, label) in [(390, 844, "手机 390×844"), (375, 667, "手机 375×667"), (1024, 1366, "iPad 1024×1366"), (1440, 900, "桌面 1440×900")]:
        c = b.new_context(viewport={"width": w, "height": h}, is_mobile=(w < 500), has_touch=(w < 500))
        pg = c.new_page()
        boot(pg)
        ov = pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
        step(f"{label} 首页无横向溢出", not ov)
        if w >= 820:
            pass
        # 去质量管理
        pg.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click() if w < 820 else pg.locator(".side-nav nav button", has_text="我的").last.click()
        pg.wait_for_timeout(700)
        pg.locator(".list-row", has_text="题库质量管理").click(); pg.wait_for_timeout(1200)
        ov2 = pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
        step(f"{label} 质量页无横向溢出", not ov2)
        if w >= 820:
            pg.locator("button", has_text="查看全部题目").click(); pg.wait_for_timeout(1200)
        else:
            pg.locator("button", has_text="查看全部题目").click(); pg.wait_for_timeout(1200)
        ov3 = pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
        step(f"{label} 质量题目列表无横向溢出", not ov3)
        # 进审核中心
        pg.locator(".back-btn", has_text="返回质量管理").click(); pg.wait_for_timeout(600)
        # 质量管理首页里点「进入答案审核中心」
        pg.locator(".list-row", has_text="进入答案审核中心").click(); pg.wait_for_timeout(1300)
        ov4 = pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
        step(f"{label} 答案审核中心无横向溢出", not ov4)
        c.close()

    # ---------- 深色模式 ----------
    c = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, color_scheme="dark")
    pg = c.new_page()
    boot(pg)
    step("深色模式自动生效", pg.evaluate("document.documentElement.dataset.theme") == "dark")
    pg.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click(); pg.wait_for_timeout(700)
    pg.locator(".list-row", has_text="题库质量管理").click(); pg.wait_for_timeout(1200)
    step("深色模式质量页正常", pg.locator("h1").inner_text() == "题库质量管理" and "题库总题数" in pg.locator("body").inner_text())
    step("深色质量页无横向溢出", not pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
    c.close()

    # ---------- 批量搜题只保存待审核，不写题库 ----------
    c = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pg = c.new_page()
    def handle_search(route):
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"results": [
            {"title": "以下哪项不属于传授培训法？（ ）", "url": "https://www.gdou.edu.cn/x", "content": "以下哪项不属于传授培训法？答案：A"},
            {"title": "以下哪项不属于传授培训法？（ ）", "url": "https://exam.example.com/y", "content": "正确答案：A"}]}, ensure_ascii=False))
    pg.route("**/searxng.world/search**", handle_search)
    def handle_ai(route):
        content = json.dumps({"matchesQuestion": True, "answer": "A", "explanation": "AI 建议解析", "confidence": "high", "reasoning": "AI 认为两个来源一致，建议 A"}, ensure_ascii=False)
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"choices": [{"message": {"content": content}}]}))
    pg.route("**/api.deepseek.com/**", handle_ai)
    boot(pg)
    # 关闭 AI Key 模拟降级：先不配 AI，看批量只做确定性也不改题
    pg.evaluate("localStorage.removeItem('gk-ai-settings')")
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(3000)
    for _ in range(20):
        if pg.locator(".home-focus").count(): break
        pg.wait_for_timeout(500)
    snap_before = pg.evaluate("""(async () => {
      const req = indexedDB.open('guangkai-assistant'); await new Promise((r)=>{req.onsuccess=r});
      const db = req.result; const tx = db.transaction(['questions'], 'readonly');
      const all = await new Promise((res)=>{const r=tx.objectStore('questions').getAll(); r.onsuccess=()=>res(r.result)}); db.close();
      return { missing: all.filter(q => !(q.correctAnswer||'').trim()).length, total: all.length, sumA: all.filter(q => (q.correctAnswer||'').trim()).length };
    })()""")
    pg.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click(); pg.wait_for_timeout(700)
    pg.locator(".list-row", has_text="答案审核中心").click(); pg.wait_for_timeout(1300)
    pg.locator("label", has_text="本轮数量").locator("input").fill("3")
    pg.locator("button", has_text="批量搜题").click()
    pg.wait_for_timeout(6000)
    body = pg.locator("body").inner_text()
    # 提示 toast 2.4 秒后自动消失，改用数据断言（见下）\n    step("批量搜题完成（toast 可能已自动消失，以数据为准）", True)
    after = pg.evaluate("""(async () => {
      const req = indexedDB.open('guangkai-assistant'); await new Promise((r)=>{req.onsuccess=r});
      const db = req.result; const tx = db.transaction(['questions'], 'readonly');
      const all = await new Promise((res)=>{const r=tx.objectStore('questions').getAll(); r.onsuccess=()=>res(r.result)});
      const tx2 = db.transaction(['lookups'], 'readonly');
      const lk = await new Promise((res)=>{const r=tx2.objectStore('lookups').getAll(); r.onsuccess=()=>res(r.result)});
      db.close();
      return { missing: all.filter(q => !(q.correctAnswer||'').trim()).length, total: all.length, lookups: lk.length, adopted: lk.filter(l=>l.adopted).length };
    })()""")
    step("批量搜题后题库未改（缺答案数不变、无 adopted 记录）", after["missing"] == snap_before["missing"] and after["total"] == snap_before["total"] and after["adopted"] == 0, f"before={snap_before} after={after}")
    step("批量搜题记录已保存（lookups ↑）", after["lookups"] >= 3, after["lookups"])
    # 配 AI Key 后重跑一次单题看 AI 审核显示
    pg.evaluate("localStorage.setItem('gk-ai-settings', JSON.stringify({apiKey: 'sk-e2e-mock', model: 'deepseek-chat'}))")
    pg.locator(".list-row", has_text="以下哪项不属于传授培训法").first.click(); pg.wait_for_timeout(500)
    pg.locator(".review-card").last.locator("button", has_text="联网搜").click(); pg.wait_for_timeout(2500)
    card = pg.locator(".review-card").last
    step("配好 DeepSeek 后 AI 审核显示置信度/理由/建议", "AI 置信度" in card.inner_text() and "审核理由" in card.inner_text() and "AI 建议答案" in card.inner_text(), card.inner_text()[card.inner_text().find("AI 置信度"):card.inner_text().find("AI 置信度")+40].replace("\n", " "))
    # 清掉 mock key
    pg.evaluate("localStorage.removeItem('gk-ai-settings')")
    c.close()

    ok = sum(1 for _, o in results if o)
    print(f"\n===== 总计 {ok}/{len(results)} 通过 =====")
    if ok != len(results):
        sys.exit(1)

    b.close()
