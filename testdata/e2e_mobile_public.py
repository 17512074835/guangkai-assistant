import os, sys, io, json, time
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
PUB = "https://87415f89a545e381-120-239-209-168.serveousercontent.com"
OUT = r"D:\期末练习"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=EDGE)
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3,
                              is_mobile=True, has_touch=True, locale="zh-CN")
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    t0 = time.time()
    page.goto(PUB, wait_until="domcontentloaded", timeout=60000)
    page.wait_for_timeout(1000)
    cont = page.get_by_role("button", name="Continue to Site")
    if not cont.count():
        cont = page.get_by_role("link", name="Continue to Site")
    if cont.count():
        cont.first.click()
        page.wait_for_load_state("networkidle", timeout=60000)
        page.wait_for_timeout(1500)
    print("app loaded:", page.title(), "| 1st load s:", round(time.time()-t0,1))
    print("overflow-x:", page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth"))
    page.screenshot(path=os.path.join(OUT, "_mobile_home.png"))

    page.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click()
    page.wait_for_timeout(800)
    page.screenshot(path=os.path.join(OUT, "_mobile_me.png"), full_page=True)

    btn = page.locator(".list-row", has_text="一键载入内置题库").first
    print("builtin btn visible:", btn.count() > 0 and btn.is_visible())
    if btn.count():
        btn.click()
        page.wait_for_selector(".import-msg.ok", timeout=90000)
        print("import msg:", page.locator(".import-msg").first.inner_text())
        page.wait_for_timeout(500)
        page.screenshot(path=os.path.join(OUT, "_mobile_me_loaded.png"), full_page=True)

    page.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click()
    page.wait_for_timeout(800)
    print("home stats:", page.locator(".stats-grid").inner_text().replace("\n", " | ")[:100])
    page.screenshot(path=os.path.join(OUT, "_mobile_home_loaded.png"))

    page.locator("nav.tabbar").get_by_role("button", name="开始刷题", exact=True).click()
    page.wait_for_timeout(600)
    page.select_option("#pick-course", label=page.locator("#pick-course option", has_text="经济学基础").inner_text())
    page.locator(".page button.btn-primary", has_text="开始刷题").click()
    page.wait_for_timeout(1200)
    chip = page.locator(".chip", has_text="/ 50 题").first
    print("round chip:", chip.inner_text() if chip.count() else "n/a")
    page.screenshot(path=os.path.join(OUT, "_mobile_round.png"))
    page.locator(".option").first.click()
    page.get_by_role("button", name="提交答案").click()
    page.wait_for_timeout(800)
    txt = page.locator(".result-box").inner_text().replace("\n", " ")[:100] if page.locator(".result-box").count() else "none"
    print("result:", txt)
    page.screenshot(path=os.path.join(OUT, "_mobile_round_answered.png"))

    # SW / manifest
    sw = page.evaluate("navigator.serviceWorker ? 'supported' : 'no'")
    print("SW:", sw)
    # 离线测试
    ctx.set_offline(True)
    page.reload(wait_until="domcontentloaded")
    page.wait_for_timeout(1500)
    print("offline reload title:", page.title())
    ctx.set_offline(False)
    print("page errors:", errs[:3])
    ctx.close()
    browser.close()
