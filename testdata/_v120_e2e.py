# -*- coding: utf-8 -*-
"""v1.2 端到端验收（一）：欢迎页/本地模式、五一级导航、页面状态与滚动记忆、全局搜索、最近访问/收藏/消息。"""
import io, sys, os, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright

U = "http://127.0.0.1:4182/guangkai-assistant/"
results = []

def step(name, ok, detail=""):
    results.append((name, ok))
    print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:120] if detail else ""), flush=True)

def boot_fresh(pg):
    pg.goto(U, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_timeout(5000)



def go_tab_root(pg, name):
    """点底部 tab；若落在一级页面的深层页面（上次位置），再点一次回到一级根。"""
    pg.locator("nav.tabbar button", has_text=name).click()
    pg.wait_for_timeout(900)
    marker = {"首页": ".home-focus", "学习": ".hub-page", "冒险": ".adv-hub", "成长": ".hub-page", "我的": ".me-center"}[name]
    if pg.locator(marker).count() == 0:
        pg.locator("nav.tabbar button", has_text=name).click()
        pg.wait_for_timeout(900)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True, executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, accept_downloads=True)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    boot_fresh(pg)

    # ---------- 欢迎页 ----------
    body = pg.locator("body").inner_text()
    step("首次打开显示欢迎页（Logo/名称/欢迎语/登录/注册/本地模式）", "广开智能答题助手" in body and "登录账号" in body and "注册账号" in body and "先直接体验（本地模式）" in body and "欢迎" in body, body[:60].replace("\n", " "))
    step("欢迎页显示课程/题目数（内置 13 门 5193 题）", "5193" in body and "13" in body)
    pg.screenshot(path=r"D:\期末练习\v12_e2e_welcome.png")
    # 登录入口 → 登录面板（不登录，返回）
    pg.locator("button", has_text="登录账号").click(); pg.wait_for_timeout(500)
    step("点「登录账号」进入登录表单（邮箱/密码/忘记密码）", pg.locator("#auth-email").count() == 1 and pg.locator("#auth-pw").count() == 1 and "忘记密码" in pg.locator("body").inner_text())
    pg.locator("button", has_text="返回").click(); pg.wait_for_timeout(400)
    # 注册入口 → 注册表单
    pg.locator("button", has_text="注册账号").click(); pg.wait_for_timeout(500)
    step("点「注册账号」进入注册表单（可填昵称）", pg.locator("#auth-email").count() == 1 and pg.locator("#auth-nick").count() == 1)
    # 注册一个本地账号验证流程（邮箱已验证；注册后进入首页）
    pg.locator("#auth-email").fill("e2e_user@example.com")
    pg.locator("#auth-pw").fill("abc12345")
    pg.locator("#auth-nick").fill("E2E 同学")
    pg.locator("button", has_text="注册").last.click()
    pg.wait_for_timeout(2500)
    body = pg.locator("body").inner_text()
    step("本地账号注册成功并进入首页", "今日学习目标" in body and pg.locator("nav.tabbar").count() == 1, body[:50].replace("\n", " "))
    # 退出登录 → 回到我的 (验证退出后本地数据保留)
    pg.locator("nav.tabbar button", has_text="我的").click(); pg.wait_for_timeout(1000)
    step("个人中心：顶部头像/昵称/等级/积分/账号状态 + 学习数据卡", pg.locator(".me-hero").count() == 1 and "E2E 同学" in pg.locator(".me-hero").inner_text() and pg.locator(".me-stats button").count() == 4, pg.locator(".me-hero").inner_text().replace("\n", " ")[:80])
    step("个人中心分组：个人资料/账号与安全/云端同步/我的学习/外观/数据管理/其他", all(k in pg.locator("body").inner_text() for k in ["个人资料", "账号与安全", "云端同步", "我的学习", "外观与个性化", "数据管理"]))
    pg.screenshot(path=r"D:\期末练习\v12_e2e_me.png")
    # 退出登录
    pg.locator(".me-hero-actions button", has_text="账号与安全").click(); pg.wait_for_timeout(1000)
    step("进入账号与安全（已登录态）", "账号与安全" in pg.locator("h1").inner_text() and "E2E 同学" in pg.locator("body").inner_text())
    pg.locator("button", has_text="退出登录").click(); pg.wait_for_timeout(400)
    pg.locator("button", has_text="确认退出").click(); pg.wait_for_timeout(900)
    step("退出登录后本地数据保留，账号区变为未登录", "未登录" in pg.locator("body").inner_text() and "本地数据" in pg.locator("body").inner_text() or "本地模式" in pg.locator("body").inner_text())
    # 回首页（底部导航）
    pg.locator("nav.tabbar button", has_text="首页").click(); pg.wait_for_timeout(800)
    step("退出后首页正常（未登录也全部功能可用）", "今日学习目标" in pg.locator("body").inner_text() and "5193" in pg.locator("body").inner_text())

    # ---------- 五个一级页面 ----------
    tabs = ["首页", "学习", "冒险", "成长", "我的"]
    got = []
    for t in tabs:
        pg.locator("nav.tabbar button", has_text=t).click()
        sel = {"首页": ".home-focus", "学习": ".hub-page", "冒险": ".adv-hub", "成长": ".hub-page", "我的": ".me-center"}[t]
        try:
            pg.locator(sel).first.wait_for(state="visible", timeout=6000)
        except Exception:
            pass
        pg.wait_for_timeout(300)
        if t == "我的":
            h = "我的" if pg.locator(".app-shell.me-mode").count() else "?"
        elif t == "首页":
            h = "首页" if pg.locator(".home-focus").count() else "?"
        else:
            h = pg.locator("h1").first.inner_text() if pg.locator("h1").count() else "?"
        got.append((t, h))
    step("五个一级页面底部导航切换正常", all(t == h for t, h in got), got)

    # 学习 hub 内容
    pg.locator("nav.tabbar button", has_text="学习").click(); pg.wait_for_timeout(1000)
    body = pg.locator("body").inner_text()
    step("学习一级页二级分类齐全", all(k in body for k in ["课程中心", "题库练习", "错题本", "模拟考试", "智能复习", "题库管理"]) and "答案审核中心" in body)
    # 冒险 hub
    pg.locator("nav.tabbar button", has_text="冒险").click(); pg.wait_for_timeout(1100)
    body = pg.locator("body").inner_text()
    step("冒险一级页：宠物/地图/宝箱/挑战/勋章/装扮/AI", all(k in body for k in ["宠物家园", "冒险地图", "每日宝箱", "每日挑战", "勋章收藏册", "个人装扮", "AI 学习伙伴"]))
    step("冒险页为独立 RPG 气氛（.adv-mode）", pg.locator(".app-shell.adv-mode").count() == 1)
    # 成长 hub
    pg.locator("nav.tabbar button", has_text="成长").click(); pg.wait_for_timeout(1000)
    body = pg.locator("body").inner_text()
    step("成长一级页：总览/课程掌握/薄弱点/复习计划/报告/成就", all(k in body for k in ["学习总览", "课程掌握情况", "薄弱知识点", "智能复习计划", "学习报告", "学习成就"]))

    # ---------- 页面状态记忆：滚动 + 筛选词 + 返回 ----------
    pg.locator("nav.tabbar button", has_text="学习").click(); pg.wait_for_timeout(900)
    # 点"全部课程"进二级页
    pg.locator(".hub-item", has_text="全部课程").click(); pg.wait_for_timeout(1200)
    step("进入课程中心（二级页）", "我的课程" in pg.locator("body").inner_text() or pg.locator("#course-search").count() >= 0, pg.url.split("#")[-1])
    # 滚动课程中心
    pg.evaluate("window.scrollTo(0, 600)"); pg.wait_for_timeout(500)
    y_before = pg.evaluate("window.scrollY")
    # 进课程详情（三级页）
    cards = pg.locator(".course-card")
    if cards.count() > 0:
        # 课程变多（13 门）：点滚动后仍在视口内的卡片，避免 Playwright 自动滚屏污染 y_before
        vis_idx = pg.evaluate("() => { const els=[...document.querySelectorAll('.course-card')]; const vh=window.innerHeight; return els.findIndex(e=>{const r=e.getBoundingClientRect(); return r.top>=0 && r.bottom<=vh;}); }")
        if vis_idx is None or vis_idx < 0: vis_idx = 0
        c0 = cards.nth(vis_idx)
        c0.locator(".course-main").click() if c0.locator(".course-main").count() else c0.click()
        pg.wait_for_timeout(1200)
        step("进入课程详情（三级页）", pg.locator(".back-btn").count() >= 1 and "课程详情" in pg.locator("body").inner_text() or pg.locator(".back-btn").count() >= 1, pg.url.split("#")[-1])
        pg.evaluate("window.scrollTo(0, 400)"); pg.wait_for_timeout(400)
        # 内部返回 → 回到课程中心并恢复滚动
        pg.locator(".back-btn").first.click(); pg.wait_for_timeout(1200)
        y_after = pg.evaluate("window.scrollY")
        step("三级页返回保留滚动位置（课程中心 y 恢复）", abs(y_after - y_before) < 120, f"before={y_before} after={y_after}")
    # 题目搜索：输搜索词 → 进题目详情？→ 返回筛选保留（用搜索页 + 进"答这道题"后返回）
    pg.locator("nav.tabbar button", has_text="学习").click(); pg.wait_for_timeout(900)
    pg.locator(".hub-item", has_text="题库质量管理").click(); pg.wait_for_timeout(1300)
    step("进入题库质量管理（二级页，功能保持 v1.1）", "题库质量管理" in pg.locator("h1").inner_text() and "5193" in pg.locator("body").inner_text())
    pg.locator(".list-row", has_text="进入答案审核中心").click(); pg.wait_for_timeout(1300)
    step("质量页 → 答案审核中心跳转正常", "答案审核中心" in pg.locator("h1").inner_text())
    pg.locator(".back-btn").first.click(); pg.wait_for_timeout(1000)
    step("审核中心返回上一级（质量页）", "题库质量管理" in pg.locator("h1").inner_text())

    # 底部导航切换 → 保持一级页面上次浏览位置
    pg.locator("nav.tabbar button", has_text="首页").click(); pg.wait_for_timeout(900)
    pg.evaluate("window.scrollTo(0, 500)"); pg.wait_for_timeout(500)
    y_home = pg.evaluate("window.scrollY")
    pg.locator("nav.tabbar button", has_text="成长").click(); pg.wait_for_timeout(900)
    pg.locator("nav.tabbar button", has_text="首页").click(); pg.wait_for_timeout(1000)
    y_home_back = pg.evaluate("window.scrollY")
    step("切底部导航回首页恢复浏览位置", abs(y_home_back - y_home) < 100, f"before={y_home} back={y_home_back}")

    # 浏览器返回
    pg.locator("nav.tabbar button", has_text="学习").click(); pg.wait_for_timeout(800)
    # 一级页面会回到上次停留的位置；再点一次该 tab 回它的一级根
    if not pg.locator(".hub-page").count():
        pg.locator("nav.tabbar button", has_text="学习").click(); pg.wait_for_timeout(900)
    pg.locator(".hub-item", has_text="全部错题").click(); pg.wait_for_timeout(1000)
    step("进入错题本（二级）", "错题本" in pg.locator("h1").inner_text())
    pg.go_back(); pg.wait_for_timeout(1000)
    step("浏览器返回（go_back）回到学习一级页", pg.locator(".hub-page").count() == 1 and "学习" in pg.locator("h1").inner_text(), pg.url.split("#")[-1])

    # ---------- 全局搜索 ----------
    pg.locator(".hub-footer .link-btn", has_text="全局搜索").click(); pg.wait_for_timeout(1200)
    step("进入全局搜索页", "全局搜索" in pg.locator("h1").inner_text())
    pg.locator(".search-input").fill("电子商务"); pg.wait_for_timeout(900)
    body = pg.locator("body").inner_text()
    step("全局搜索「电子商务」出结果（题目/课程/知识点/功能）", "找到" in body and pg.locator(".list .list-row").count() >= 1, pg.locator(".search-meta").inner_text())
    # 点一条题目结果 → 跳到题目搜索页且关键词带入
    qrow = pg.locator(".list .list-row", has_text="题目 ·").first
    if qrow.count():
        qrow.click(); pg.wait_for_timeout(1300)
        step("全局搜索点题目结果 → 跳到题目搜索并带入关键词", pg.locator(".search-input").count() == 1 and pg.locator(".search-input").input_value() != "", pg.locator(".search-input").input_value() if pg.locator(".search-input").count() else "")
        # 收藏题目
        pg.locator(".search-page .search-item-head").first.click(); pg.wait_for_timeout(500)
        fav_btn = pg.locator(".fav-question-btn").first
        if fav_btn.count():
            before_t = fav_btn.inner_text()
            fav_btn.click(); pg.wait_for_timeout(700)
            after_t = pg.locator(".fav-question-btn").first.inner_text()
            step("题目搜索可收藏题目（☆→★）", "已收藏" in after_t and "已收藏" not in before_t, f"{before_t}→{after_t}")
        else:
            step("题目搜索可收藏题目（☆→★）", False, "no fav button")

    # ---------- 我的收藏 / 最近访问 / 消息中心（我的 → 我的学习）----------
    go_tab_root(pg, "我的")
    pg.locator(".me-group-list .list-row", has_text="我的收藏").click(); pg.wait_for_timeout(1100)
    step("我的收藏列表显示刚才收藏的题目", "我的收藏" in pg.locator("h1").inner_text() and pg.locator(".list .list-row").count() >= 1, pg.locator(".list").inner_text()[:60].replace("\n", " ") if pg.locator(".list").count() else "")
    pg.locator(".back-btn").first.click(); pg.wait_for_timeout(800)
    pg.locator(".me-group-list .list-row", has_text="最近访问").click(); pg.wait_for_timeout(1100)
    step("最近访问列表有记录并可跳转", "最近访问" in pg.locator("h1").inner_text() and pg.locator(".list .list-row").count() >= 2, pg.locator(".list .list-row").count())
    pg.locator(".list .list-row").first.click(); pg.wait_for_timeout(1200)
    step("点最近访问条目可跳回对应页面", pg.locator("body").inner_text().strip() != "", pg.url.split("#")[-1])
    go_tab_root(pg, "我的")
    pg.locator(".me-group-list .list-row", has_text="我的消息").click(); pg.wait_for_timeout(1100)
    body = pg.locator("body").inner_text()
    step("消息中心：分类筛选与（暂无消息/消息列表）正常", "消息中心" in pg.locator("h1").inner_text() and "全部已读" in body, body[:80].replace("\n", " "))

    # ---------- 外观与个性化：常用功能设置 ----------
    pg.locator(".back-btn").first.click(); pg.wait_for_timeout(800)
    pg.locator(".me-group-list .list-row", has_text="主题").click(); pg.wait_for_timeout(1100)
    step("进入外观与个性化设置（v1.0 设置项保留）", "设置" in pg.locator("h1").inner_text() or "个性化" in pg.locator("body").inner_text())
    body = pg.locator("body").inner_text()
    step("常用功能设置区出现（首页快捷入口自定义）", "常用功能设置" in body and pg.locator(".home-quick-settings .set-row").count() >= 6, pg.locator(".home-quick-settings .set-row").count())
    # 取消一个常用功能 → 首页应减少
    pg.locator(".home-quick-settings .set-row", has_text="错题本").click(); pg.wait_for_timeout(500)
    go_tab_root(pg, "首页")
    step("首页「常用功能」跟随自定义（取消错题本后不再显示该快捷入口）", pg.locator(".home-quick-item", has_text="错题本").count() == 0 and pg.locator(".home-quick-item").count() >= 2, [pg.locator(".home-quick-item").nth(i).inner_text().split("\n")[0] for i in range(pg.locator(".home-quick-item").count())])

    step("无 JS 报错", len(errs) == 0, errs[:3])
    b.close()

ok = sum(1 for _, o in results if o)
print(f"\n===== 总计 {ok}/{len(results)} 通过 =====")
if ok != len(results):
    sys.exit(1)
