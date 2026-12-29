# -*- coding: utf-8 -*-
"""v1.4.0 体验修复验收 E2E（真实浏览器，隔离 context）：
  R1 返回不闪屏：返回后 .page 的 animation-name 为 none（dir-back），前进时保留动画
  R2 首页「开始刷题」直达答题（不再停在选课页）
  R3 每日宝箱独立页：首页宝箱卡片 + 冒险 Hub 入口直达；未解锁显示差什么、去签到/去刷题
  R4 缩放锁定：viewport 禁用缩放 + CSS touch-action
  R5 五页背景：设置背景 → 保存 → 首页 .main-area 应用 → 切到学习页有独立背景/统一背景 → 刷新后保留
  R6 更新日志：关于页只有一条入口；点进去按版本逐条列
  R7 冒险地图：两门课程的地图关卡标题不同（10 门课程专属主题）；自建课程仍走通用规则
  R8 首页消息直达消息中心；题目搜索直达题目搜索
"""
import io, sys, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright
from _e2e_autonext_off import patch_browser

U = "http://127.0.0.1:4182/guangkai-assistant/"
results = []
def step(name, ok, detail=""):
    results.append((name, ok)); print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:170] if detail else ""), flush=True)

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
    patch_browser(b)
    ctx = b.new_context(viewport={"width": 430, "height": 932})
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    enter(pg)

    # R4 缩放锁定
    vp = pg.locator('meta[name=viewport]').get_attribute("content")
    step("R4 viewport 禁止缩放", "maximum-scale=1" in vp and "user-scalable=no" in vp, vp)
    ta = pg.evaluate("getComputedStyle(document.documentElement).touchAction")
    step("R4 touch-action: manipulation 生效", ta == "manipulation", ta)

    # R6 更新日志
    pg.evaluate("location.hash = '#/me/about'"); pg.wait_for_timeout(1600)
    about = pg.locator("body").inner_text()
    entries = pg.locator(".about-changelog-entry").count()
    step("R6 关于页只有一条更新日志入口（不再铺开版本列表）", entries == 1 and "共" in about and "v1.2.3" not in about, f"entries={entries} | " + about[:110].replace("\n", " "))
    pg.get_by_role("button", name="更新日志").click(); pg.wait_for_timeout(1400)
    log = pg.locator("body").inner_text()
    step("R6 更新日志页按版本逐条列（含 v1.4.0 与旧版本）", "v1.4.0" in log and "v1.2.4" in log and "返回不再闪屏" in log, log[:120].replace("\n", " "))

    # R2 首页开始刷题 → v1.4.2：先进选科目页（点科目卡片后直达答题）
    pg.evaluate("location.hash = '#/home'"); pg.wait_for_timeout(1500)
    pg.locator(".home-go-btn").click(); pg.wait_for_timeout(1500)
    direct = pg.locator(".subj-card").count() >= 10
    step("R2 首页「开始刷题」先进入选科目页（v1.4.2）", direct, pg.url.split("#")[-1][:60])
    _picked = False
    for _nm in ["经济法基础", "电子商务概论", "市场营销", "形势与政策"]:
        _c = pg.locator(".subj-card", has_text=_nm).first
        if _c.count() and _c.is_enabled():
            _c.click(); _picked = True; break
    okd = False
    for _ in range(25):
        pg.wait_for_timeout(400)
        if pg.locator(".q-card").count() >= 1: okd = True; break
    step("R2 点科目卡片后直达答题", okd, pg.url.split("#")[-1][:60])

    # R1 返回不闪屏：前进时动画存在，返回后 dir-back 关闭动画
    fwd_anim = pg.evaluate("getComputedStyle(document.querySelector('.page')).animationName")
    pg.go_back(); pg.wait_for_timeout(1200)
    cls = pg.locator(".page-route").get_attribute("class")
    back_anim = pg.evaluate("getComputedStyle(document.querySelector('.page')).animationName")
    step("R1 返回后不重播进场动画（dir-back，animation none）", "dir-back" in (cls or "") and back_anim in ("none", ""), f"class={cls} anim={back_anim}")
    step("R1 前进方向仍保留页面进场动画", fwd_anim not in ("none", ""), f"fwd={fwd_anim}")

    # R8 消息直达 / 题目搜索直达
    pg.evaluate("location.hash = '#/home'"); pg.wait_for_timeout(1400)
    pg.locator(".home-msg-btn").click(); pg.wait_for_timeout(1400)
    step("R8 首页消息按钮直达消息中心", "消息中心" in pg.locator("body").inner_text() and pg.url.endswith("me/messages"), pg.url.split("#")[-1])
    pg.evaluate("location.hash = '#/home'"); pg.wait_for_timeout(1400)
    pg.locator(".home-action", has_text="题目搜索").click(); pg.wait_for_timeout(1500)
    step("R8 首页「题目搜索」直达题目搜索页", pg.locator(".search-input").count() == 1, pg.url.split("#")[-1])

    # R3 宝箱
    pg.evaluate("location.hash = '#/home'"); pg.wait_for_timeout(1400)
    pg.locator(".home-tile", has_text="每日宝箱").click(); pg.wait_for_timeout(1600)
    chest_body = pg.locator("body").inner_text()
    step("R3 首页宝箱卡片直达宝箱页", pg.url.endswith("adventure/chest") and "每日宝箱" in chest_body, pg.url.split("#")[-1] + " | " + chest_body[:100].replace("\n", " "))
    step("R3 宝箱页显示解锁条件与「去签到/去刷题」", ("去签到" in chest_body or "去刷题" in chest_body) and "有效答题" in chest_body, chest_body[:140].replace("\n", " "))
    pg.evaluate("location.hash = '#/adventure'"); pg.wait_for_timeout(1500)
    pg.locator(".hub-section", has_text="每日宝箱").locator(".hub-item").first.click(); pg.wait_for_timeout(1500)
    step("R3 冒险 Hub 宝箱入口直达宝箱页", pg.url.endswith("adventure/chest") and "今日宝箱" in pg.locator("body").inner_text(), pg.url.split("#")[-1])

    # R7 地图差异
    pg.evaluate("location.hash = '#/adventure/map'"); pg.wait_for_timeout(1400)
    courses = pg.evaluate("Array.from(document.querySelectorAll('.list-row .title')).map(e => e.textContent)")
    def map_titles(name):
        pg.evaluate("location.hash = '#/adventure/map'"); pg.wait_for_timeout(1200)
        pg.locator(".list-row", has_text=name).first.click(); pg.wait_for_timeout(1800)
        return pg.evaluate("Array.from(document.querySelectorAll('.adv-map-title')).map(e => e.textContent)")
    t_econ = map_titles("经济法基础")
    t_mkt = map_titles("市场营销")
    step("R7 冒险地图：经济法基础有自己专属主题关卡", any("公司与市场主体法" in x for x in t_econ) and "合同法" in "".join(x for x in t_econ), t_econ[:6])
    step("R7 冒险地图：市场营销关卡与经济法不同（不混用同一套地图）", set(t_econ) != set(t_mkt) and any("消费者行为" in x or "价格策略" in x for x in t_mkt), t_mkt[:6])
    step("R7 冒险地图：10 门课程入口都在", len(courses) >= 10, len(courses))

    # R5 五页背景
    pg.evaluate("location.hash = '#/me/customize'"); pg.wait_for_timeout(2000)
    step("R5 个性化页出现「页面背景（五个一级页面）」区块", "页面背景（五个一级页面）" in pg.locator("body").inner_text())
    # 选择全部页面 -> 内置素材 aurora
    pg.locator(".pb-tab", has_text="全部页面").click(); pg.wait_for_timeout(300)
    pg.locator(".pb-tab", has_text="全部页面").click()
    sw = pg.locator(".card").first.locator(".cust-swatch", has_text="极光").first
    sw.click(); pg.wait_for_timeout(400)
    pg.locator("button.btn-primary", has_text="保存").last.click(); pg.wait_for_timeout(1200)
    pg.evaluate("location.hash = '#/home'"); pg.wait_for_timeout(1500)
    img_home = pg.evaluate("getComputedStyle(document.querySelector('.main-area')).backgroundImage")
    step("R5 保存后首页应用统一背景（极光渐变）", "gradient" in img_home, img_home[:90])
    pg.locator("nav.tabbar button", has_text="学习").click(); pg.wait_for_timeout(1200)
    img_learn = pg.evaluate("getComputedStyle(document.querySelector('.main-area')).backgroundImage")
    step("R5 切到学习页仍应用统一背景", "gradient" in img_learn, img_learn[:90])
    # 单独给学习页设置纯色
    pg.evaluate("location.hash = '#/me/customize'"); pg.wait_for_timeout(1800)
    pg.locator(".pb-tab", has_text="学习").first.click(); pg.wait_for_timeout(300)
    pg.locator(".card").first.locator("button", has_text="纯色").first.click(); pg.wait_for_timeout(300)
    pg.locator(".card").first.locator(".cust-swatch", has_text="#eef2ff").first.click(); pg.wait_for_timeout(300)
    pg.locator("button.btn-primary", has_text="保存").last.click(); pg.wait_for_timeout(1000)
    pg.locator("nav.tabbar button", has_text="学习").click(); pg.wait_for_timeout(1300)
    bg_learn = pg.evaluate("getComputedStyle(document.querySelector('.main-area')).backgroundColor")
    step("R5 学习页单独背景覆盖统一背景（纯色 #eef2ff）", bg_learn.replace(" ", "") in ("rgb(238,242,255)",), bg_learn)
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(3500)
    bg_learn2 = pg.evaluate("getComputedStyle(document.querySelector('.main-area')).backgroundColor")
    step("R5 刷新后背景设置保留", bg_learn2.replace(" ", "") in ("rgb(238,242,255)",), bg_learn2)
    pg.locator("nav.tabbar button", has_text="我的").click(); pg.wait_for_timeout(1200)
    print("  (info) 我的页背景 custom:", pg.locator(".me-hero").count())

    step("全程无 JS 报错", len(errs) == 0, errs[:3])
    ctx.close(); b.close()

passed = sum(1 for _, ok in results if ok)
print(f"\n===== v1.4.0 验收 {passed}/{len(results)} 通过 =====")
sys.exit(0 if passed == len(results) else 1)
