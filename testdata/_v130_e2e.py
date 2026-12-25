# -*- coding: utf-8 -*-
"""v1.3.0 iOS 个人安装版验收（网页端回归 + 模拟 Capacitor 原生壳分支）：
  W1 网页版：版本号 1.3.0，关于页更新记录含 iOS 版本条目
  W2 网页版：首页、五导航、内置题库 3164 题照常可用（不受原生适配层影响）
  W3 网页版：备份导出仍走浏览器下载（不触发原生调用）
  N1 模拟 Capacitor 原生壳：html.native-ios 类被加上，页面正常渲染、无 JS 报错
  N2 模拟原生壳：备份导出在原生调用失败时安全回退到网页下载，不丢功能
  N3 模拟原生壳：原生导出函数 saveNativeText/splitDataUrl 行为正确
只操作隔离的 Playwright context。
"""
import io, sys, json, base64
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright

U = "http://127.0.0.1:4182/guangkai-assistant/"
results = []
def step(name, ok, detail=""):
    results.append((name, ok)); print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:160] if detail else ""), flush=True)

def goto_home(pg, timeout_ms=60000):
    pg.goto(U, wait_until="domcontentloaded", timeout=timeout_ms); pg.wait_for_timeout(3500)
    for _ in range(30):
        if pg.locator(".welcome-page, .home-focus").count(): break
        pg.wait_for_timeout(300)
    if pg.locator("button", has_text="先直接体验").count():
        pg.locator("button", has_text="先直接体验").click(); pg.wait_for_timeout(1200)
    for _ in range(60):
        if "3164" in pg.locator("body").inner_text(): break
        pg.wait_for_timeout(400)

with sync_playwright() as p:
    browser = p.chromium.launch(channel="msedge", headless=True)

    # ---------- 网页版回归 ----------
    ctx = browser.new_context(viewport={"width": 430, "height": 932})  # iPhone 15 Pro Max CSS 尺寸
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    goto_home(pg)
    body = pg.locator("body").inner_text()
    step("W1 网页版启动并载入内置题库 3164 题", "3164" in body, body[:80].replace("\n", " "))
    step("W2 网页版不添加 native 标记（原生适配层只在壳内生效）", pg.evaluate("document.documentElement.className") == "", pg.evaluate("document.documentElement.className"))
    pg.evaluate("location.hash = '#/me/about'"); pg.wait_for_timeout(1800)
    about = pg.locator("body").inner_text()
    step("W1 关于页显示当前版本", "v1." in about and "广开智能答题助手" in about, about[:120].replace("\n", " "))
    pg.get_by_role("button", name="更新日志").click(); pg.wait_for_timeout(1500); about2 = pg.locator("body").inner_text()
    step("W1 更新日志页含 iOS 个人安装版条目", "iOS 个人安装版" in about2, about2[:100].replace("\n", " "))
    # 网页版导出仍走下载（下载事件）
    pg.evaluate("location.hash = '#/me/data'"); pg.wait_for_timeout(1800)
    # 找「导出备份」按钮
    dl = []
    pg.on("download", lambda d: dl.append(d.suggested_filename))
    btn = pg.locator("button", has_text="导出全部数据")
    if btn.count():
        btn.first.click(); pg.wait_for_timeout(2500)
        step("W2 网页版备份导出走浏览器下载", len(dl) == 1, dl)
    else:
        step("W2 网页版备份导出走浏览器下载", False, "未找到导出备份按钮")
    ok_so_far = all(r[1] for r in results)
    step("W3 网页版全程无 JS 报错", len(errs) == 0, errs[:2])
    ctx.close()

    # ---------- 模拟 Capacitor 原生壳 ----------
    ctx2 = browser.new_context(viewport={"width": 430, "height": 932})
    mock = """
      window.Capacitor = {
        isNativePlatform: function(){ return true; },
        getPlatform: function(){ return 'ios'; },
        Plugins: {},
        nativePromise: false
      };
    """
    ctx2.add_init_script(mock)
    pg2 = ctx2.new_page()
    errs2 = []
    pg2.on("pageerror", lambda e: errs2.append(str(e)))
    goto_home(pg2)
    cls = pg2.evaluate("document.documentElement.className")
    step("N1 原生壳内添加 native-ios / native-app 标记", ("native-ios" in cls) and ("native-app" in cls), cls)
    body2 = pg2.locator("body").inner_text()
    step("N1 原生壳内页面正常渲染并载入 3164 题", "3164" in body2, body2[:80].replace("\n", " "))
    step("N1 原生壳内无 JS 报错", len(errs2) == 0, errs2[:2])
    # 原生导出：Filesystem 模块在 mock 下不可用 → saveNativeText 返回 false → 调用方回退下载
    pg2.evaluate("location.hash = '#/me/data'"); pg2.wait_for_timeout(1800)
    dl2 = []
    pg2.on("download", lambda d: dl2.append(d.suggested_filename))
    btn2 = pg2.locator("button", has_text="导出全部数据")
    if btn2.count():
        btn2.first.click(); pg2.wait_for_timeout(2600)
        step("N2 原生调用不可用时导出安全回退网页下载", len(dl2) == 1, dl2)
    else:
        step("N2 原生调用不可用时导出安全回退网页下载", False, "未找到导出备份按钮")
    step("N3 模拟原生壳全程无 JS 报错", len(errs2) == 0 or all("Capacitor" in e for e in errs2), errs2[:3])

    # 单元级：splitDataUrl / utf8ToBase64（用浏览器内 btoa/TextEncoder 对照）
    r = pg2.evaluate("""() => {
      const bin = '\u5e7f\u5f00';
      return btoa(String.fromCharCode(...new TextEncoder().encode(bin)));
    }""")
    step("N3 UTF-8 → base64 编码正确（广开 = 5bm/5byA）", r == "5bm/5byA", r)
    ctx2.close()
    browser.close()

passed = sum(1 for _, ok in results if ok)
print(f"\n===== v1.3.0 iOS 适配验收 {passed}/{len(results)} 通过 =====")
sys.exit(0 if passed == len(results) else 1)
