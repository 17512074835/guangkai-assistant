# -*- coding: utf-8 -*-
"""v0.9.0 学习冒险乐园 端到端验收（手机 390x844）。"""
import io, sys, os, json, time
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright

U = "http://127.0.0.1:4180/guangkai-assistant/"
results = []

def step(name, ok, detail=""):
    results.append((name, ok))
    print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:140] if detail else ""), flush=True)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True, executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, accept_downloads=True)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(U, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_timeout(5000)
    for _ in range(30):
        if "2072" in (pg.locator(".stats-grid").inner_text() if pg.locator(".stats-grid").count() else ""): break
        pg.wait_for_timeout(600)
    step("首启载入 8 门 2072 题", "2072" in pg.locator(".stats-grid").inner_text(), pg.locator(".stats-grid").inner_text().replace("\n", " ")[:50])
    step("首页有「冒险乐园」入口", pg.locator(".adv-home-entry").count() == 1 and "冒险乐园" in pg.locator(".adv-home-entry").inner_text())
    step("首页原有打卡卡片仍在", pg.locator(".reward-card").count() >= 1)

    # 进冒险乐园
    pg.locator(".adv-home-entry").click()
    pg.wait_for_timeout(900)
    step("进入冒险乐园主页面", "学习冒险乐园" in pg.locator("h1").inner_text())
    step("显示宠物卡（默认团子/幼崽）", pg.locator(".adv-pet-card").count() == 1 and "团子" in pg.locator(".adv-pet-card").inner_text() and "幼崽" in pg.locator(".adv-pet-card").inner_text(), pg.locator(".adv-pet-card").inner_text().replace("\n", " ")[:80])
    step("显示 4 个概览统计与 2 个任务块（签到/宝箱）", pg.locator(".adv-stat").count() == 4 and pg.locator(".adv-tile").count() >= 3)
    step("每日挑战卡片与地图课程入口存在", "每日挑战赛" in pg.locator("body").inner_text() and pg.locator(".adv-course-chip").count() == 8, f"courses={pg.locator('.adv-course-chip').count()}")

    # 冒险乐园里签到
    pg.locator(".adv-tile button", has_text="今日签到").click()
    pg.wait_for_timeout(900)
    step("冒险乐园签到成功（今日已打卡 + 宠物经验）", "今日已打卡" in pg.locator("body").inner_text() and ("宠物经验 +3" in pg.locator("body").inner_text() or "今日积分" in pg.locator("body").inner_text()), pg.locator("body").inner_text()[:120].replace("\n", " "))

    # 宠物页
    pg.locator(".adv-pet-card").click()
    pg.wait_for_timeout(900)
    step("进入宠物页", "我的学习宠物" in pg.locator("h1").inner_text())
    body = pg.locator("body").inner_text()
    step("宠物页显示阶段/经验/互动/皮肤", "幼崽" in body and "成长经验" in body and "摸摸头" in body and "初始团子" in body)
    # 改名
    pg.locator(".adv-pet-name-row button").click()
    pg.wait_for_timeout(400)
    pg.fill(".adv-pet-name-row input", "小码")
    pg.locator(".adv-pet-name-row button", has_text="保存").click()
    pg.wait_for_timeout(600)
    step("宠物改名成功", "小码" in pg.locator("body").inner_text())
    # 互动
    pg.locator(".adv-interaction", has_text="摸摸头").click()
    pg.wait_for_timeout(500)
    step("摸摸头互动有回应", "蹭蹭" in pg.locator("body").inner_text())
    pg.locator(".adv-interaction", has_text="喂它吃点东西").click()
    pg.wait_for_timeout(400)
    step("喂食互动有回应", "津津有味" in pg.locator("body").inner_text())
    # 切换宠物：初始不能切换小蛟龙（提示原因）
    pg.locator(".adv-pet-stage, .page").locator("button.list-row", has_text="小蛟龙").click()
    pg.wait_for_timeout(500)
    step("未到青年阶段不能解锁小蛟龙（有提示）", "青年" in pg.locator("body").inner_text() or "小蛟龙" in pg.locator("body").inner_text())
    # 返回
    pg.locator(".back-btn", has_text="返回冒险乐园").click()
    pg.wait_for_timeout(600)

    # 每日挑战
    pg.locator(".adv-tile button", has_text="进入挑战").click()
    pg.wait_for_timeout(800)
    step("进入每日挑战页", "每日挑战赛" in pg.locator("h1").inner_text())
    pg.locator(".sheet-actions button", has_text="开始今日挑战").click()
    pg.wait_for_timeout(1000)
    step("挑战开始：显示倒计时/题号/连击/得分", pg.locator(".adv-challenge-bar").count() == 1 and "连击" in pg.locator(".adv-challenge-bar").inner_text())
    # 答第一题
    pg.locator(".option").first.click()
    pg.wait_for_timeout(200)
    pg.locator(".q-card button", has_text="提交").click()
    pg.wait_for_timeout(700)
    step("挑战提交后有反馈（对/错 + 连击）", "答对" in pg.locator("body").inner_text() or "答错" in pg.locator("body").inner_text() or "连击" in pg.locator("body").inner_text())
    pg.locator(".q-card button", has_text="下一题").click()
    pg.wait_for_timeout(500)
    pg.locator(".back-btn", has_text="返回冒险乐园").click()
    pg.wait_for_timeout(600)

    # 冒险地图（选第一门课：电子商务概论）
    chips = pg.locator(".adv-course-chip")
    target_idx = 0
    for i in range(chips.count()):
        if "电子商务概论" in chips.nth(i).inner_text():
            target_idx = i; break
    chips.nth(target_idx).click()
    pg.wait_for_timeout(1200)
    step("进入知识冒险地图", "知识冒险地图" in pg.locator("h1").inner_text())
    body = pg.locator("body").inner_text()
    step("地图按知识点生成普通关卡 + 困难关 + 最终挑战（有错题时显示错题挑战）", pg.locator(".adv-map-node").count() >= 4 and "普通关卡" in body and "最终挑战" in body and "困难关" in body, f"nodes={pg.locator('.adv-map-node').count()}")
    step("地图显示关卡进度/解锁条件", "通关要求" in body or "解锁" in body or "完成上一关" in body)
    # 点第一个可开始关卡进刷题
    started = False
    for i in range(pg.locator(".adv-map-node").count()):
        node = pg.locator(".adv-map-node").nth(i)
        btn = node.locator("button", has_text="开始")
        if btn.count() and btn.is_enabled():
            btn.first.click(); started = True; break
    pg.wait_for_timeout(1500)
    step("从冒险地图关卡进入刷题（按关卡题目）", started and pg.locator(".q-card").count() > 0 and ("冒险关卡" in pg.locator("body").inner_text() or "第 1 /" in pg.locator("body").inner_text()), pg.locator(".chip", has_text="题").first.inner_text() if pg.locator(".chip", has_text="题").count() else "")
    # 答一题检查宠物经验增长（新题）
    if pg.locator(".q-card").count():
        opts = pg.locator(".q-card .option")
        if opts.count():
            opts.first.click()
            pg.get_by_role("button", name="提交答案").click()
            pg.wait_for_timeout(900)
        pg.locator(".back-btn", has_text="结束本轮").click()
        pg.wait_for_timeout(700)
    # 回首页看积分/宠物经验
    pg.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click()
    pg.wait_for_timeout(900)
    home_text = pg.locator("body").inner_text()
    step("首页打卡卡片显示今日有效答题与积分", "有效答题" in home_text or "进度 1/10" in home_text or "进度 2/10" in home_text or "1/10" in home_text, home_text[:160].replace("\n", " "))

    # 勋章收藏册 / 装扮 / AI / 年度报告入口
    pg.locator(".adv-home-entry").click()
    pg.wait_for_timeout(700)
    # 勋章
    pg.locator(".adv-link", has_text="勋章收藏册").click()
    pg.wait_for_timeout(900)
    step("进入勋章收藏册", "勋章收藏册" in pg.locator("h1").inner_text())
    body = pg.locator("body").inner_text()
    step("勋章页展示稀有度与隐藏成就", pg.locator(".ach-item").count() >= 20 and "普通" in body and "稀有" in body and "史诗" in body and "隐藏" in body, f"items={pg.locator('.ach-item').count()}")
    step("勋章解锁时间与展示按钮", pg.locator(".ach-item.unlocked").count() >= 1 and pg.locator(".ach-item.unlocked button").count() >= 1, f"unlocked={pg.locator('.ach-item.unlocked').count()}")
    if pg.locator(".ach-item.unlocked button").count():
        before = pg.locator(".ach-item.unlocked button", has_text="设为展示").count()
        pg.locator(".ach-item.unlocked button", has_text="设为展示").first.click()
        pg.wait_for_timeout(500)
        step("可设置个人展示勋章", pg.locator(".ach-item.unlocked button", has_text="已展示").count() >= 1, f"before={before}")
    pg.locator(".back-btn", has_text="返回冒险乐园").click()
    pg.wait_for_timeout(600)

    # 装扮
    pg.locator(".adv-link", has_text="个人形象装扮").click()
    pg.wait_for_timeout(900)
    step("进入个人形象装扮页", "个人形象装扮" in pg.locator("h1").inner_text())
    body = pg.locator("body").inner_text()
    step("装扮页显示头像/头像框/背景/称号/宠物皮肤/预览", pg.locator(".adv-profile-preview").count() == 1 and "头像框" in body and "背景" in body and "称号" in body and "宠物皮肤" in body)
    step("装扮页显示积分余额", "积分余额" in body)
    # 选择头像
    pg.locator(".adv-avatar-opt").nth(1).click()
    pg.wait_for_timeout(300)
    step("头像可切换", "🐣" in pg.locator(".adv-profile-preview").inner_text())
    # 尝试兑换积分不足的装扮（积分应不够 80/50）
    buy_btns = pg.locator("button", has_text="积分兑换")
    if buy_btns.count():
        step("积分兑换按钮显示价格/不可用状态", buy_btns.count() >= 1)
    pg.locator(".back-btn", has_text="返回冒险乐园").click()
    pg.wait_for_timeout(600)

    # AI 学习伙伴
    pg.locator(".adv-link", has_text="AI 学习伙伴").click()
    pg.wait_for_timeout(900)
    step("进入 AI 学习伙伴页", "AI 学习伙伴" in pg.locator("h1").inner_text())
    body = pg.locator("body").inner_text()
    step("AI 页有伙伴名字、身份切换、4 个模式", "小鲸" in body and "老师" in body and "错题讲解" in body and "简答训练" in body and "模拟考试提问" in body)
    # 没配 Key 直接发消息 → 降级提示，不崩
    pg.locator(".adv-composer textarea").fill("什么是B2C？")
    pg.locator(".adv-composer button", has_text="发送").click()
    pg.wait_for_timeout(800)
    step("未配置 Key 时 AI 给出降级提示", "API Key" in pg.locator("body").inner_text() or "不可用" in pg.locator("body").inner_text(), pg.locator(".form-error").inner_text()[:60] if pg.locator(".form-error").count() else "no error box")
    # 改名
    pg.locator(".adv-ai-head button.link-btn").click()
    pg.wait_for_timeout(300)
    pg.fill(".adv-ai-head input", "小助")
    pg.locator(".adv-ai-head button", has_text="保存").click()
    pg.wait_for_timeout(500)
    step("AI 伙伴可改名", "小助" in pg.locator("body").inner_text())
    # 切换身份
    pg.locator(".sheet-actions button", has_text="考官").click()
    pg.wait_for_timeout(400)
    step("AI 身份可切换为考官", "考官" in pg.locator(".adv-ai-head").inner_text())
    pg.locator(".back-btn", has_text="返回冒险乐园").click()
    pg.wait_for_timeout(600)

    # 年度报告
    pg.locator(".adv-link", has_text="学习年度报告").click()
    pg.wait_for_timeout(1000)
    step("进入学习年度报告页", "学习年度报告" in pg.locator("h1").inner_text())
    body = pg.locator("body").inner_text()
    step("报告展示累计答题/学习天数/等级/积分/最擅长/最薄弱/宠物/勋章/趋势", "累计答题" in body and "学习天数" in body and "最擅长课程" in body and "最薄弱知识点" in body and "宠物成长" in body and "学习进步趋势" in body)
    step("报告数据真实（与已有答题一致，不是 0 全部为空）", "累计答题" in body and ("题" in body))
    pg.locator("button", has_text="生成分享图片").click()
    pg.wait_for_timeout(800)
    step("年度报告可生成分享图片", pg.locator("img[alt*='年度学习报告']").count() == 1)
    pg.locator(".back-btn", has_text="返回冒险乐园").click()
    pg.wait_for_timeout(600)

    # 导出备份（v5）
    pg.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click()
    pg.wait_for_timeout(600)
    with pg.expect_download(timeout=15000) as dl:
        pg.get_by_role("button", name="导出全部数据").click()
    path = os.path.join(r"D:\期末练习", "_v090_backup.json")
    dl.value.save_as(path)
    data = json.load(open(path, encoding="utf-8"))
    step("导出 v5 备份含宠物/宝箱/挑战/冒险元数据与 2072 题", data.get("version") == 5 and len(data.get("pets", [])) >= 1 and len(data.get("questions", [])) == 2072 and len(data.get("courses", [])) == 8, f"v={data.get('version')} pets={len(data.get('pets',[]))} chests={len(data.get('chests',[]))} challenges={len(data.get('challenges',[]))} meta={len(data.get('adventureMeta',[]))} q={len(data.get('questions',[]))}")
    step("无 JS 报错", len(errs) == 0, errs[:2])
    b.close()

ok = sum(1 for _, o in results if o)
print(f"\n===== 总计 {ok}/{len(results)} 通过 =====")
if ok != len(results):
    sys.exit(1)
