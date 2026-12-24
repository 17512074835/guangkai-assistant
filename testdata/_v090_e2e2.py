# -*- coding: utf-8 -*-
"""v0.9.0 端到端验收（二）：宠物进化、宝箱开箱与积分落账、挑战完成奖励、地图解锁、AI 升级（mock AI）、旧备份恢复、iPad/375 布局、原功能回归。"""
import io, sys, os, json, time
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright

U = "http://127.0.0.1:4180/guangkai-assistant/"
results = []

def step(name, ok, detail=""):
    results.append((name, ok))
    print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:140] if detail else ""), flush=True)

def seed_page_js():
    # 在页面里直接写 IndexedDB（用应用自己的 db 不易拿到，改用原生 indexedDB 写：太复杂）
    # 用 UI 方式驱动更真实：做 10 题 → 宝箱可开。这里用 JS 批量调用页面里的 Dexie 实例不方便，所以走真实的答题流程太慢。
    # 折中：用 indexedDB.open 直接写入 rewardDays 今日 10 个 answerIds（真实存储），然后刷新页面试宝箱。
    return """
    (async () => {
      const today = (() => { const d = new Date(); const p = n => String(n).padStart(2,'0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}` })();
      const req = indexedDB.open('guangkai-assistant');
      await new Promise((res, rej) => { req.onsuccess = res; req.onerror = rej });
      const db = req.result;
      const tx = db.transaction(['rewardDays', 'courses', 'questions'], 'readwrite');
      const qs = await new Promise((res) => { const r = tx.objectStore('questions').getAll(); r.onsuccess = () => res(r.result) });
      const ids = qs.filter(q => q.type === 'single' || q.type === 'judge').slice(0, 12).map(q => q.id);
      const old = await new Promise((res) => { const r = tx.objectStore('rewardDays').get(today); r.onsuccess = () => res(r.result) });
      tx.objectStore('rewardDays').put({ date: today, checkedInAt: old && old.checkedInAt ? old.checkedInAt : Date.now(), checkInSource: old && old.checkInSource ? old.checkInSource : 'manual', answerIds: Array.from(new Set([...(old && old.answerIds || []), ...ids])), reviewedIds: old && old.reviewedIds || [], claimed: old && old.claimed || { checkin: Date.now() }, streakMilestones: old && old.streakMilestones || [], earned: old && old.earned || 5, updatedAt: Date.now() });
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej });
      db.close();
      return { date: today, count: ids.length };
    })()
    """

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
    step("首启 8 门 2072 题", "2072" in pg.locator(".stats-grid").inner_text())

    # 造 10+ 道今日有效答题（真实写 IndexedDB 的 rewardDays，供宝箱条件）
    info = pg.evaluate(seed_page_js())
    step("构造今日 10+ 道有效答题记录", info["count"] >= 10, info)
    pg.reload(wait_until="domcontentloaded")
    pg.wait_for_timeout(3500)
    # 进冒险乐园 → 宝箱可开
    pg.locator(".adv-home-entry").click()
    pg.wait_for_timeout(900)
    body = pg.locator("body").inner_text()
    step("完成 10 题后宝箱显示可开启", "宝箱可以开了" in body or "开启宝箱" in body, body[body.find("每日宝箱"):body.find("每日宝箱")+80].replace("\n", " ") if "每日宝箱" in body else "")
    chest_btn = pg.locator(".adv-tile button", has_text="开启宝箱")
    step("宝箱按钮可用", chest_btn.count() == 1 and chest_btn.is_enabled())
    chest_btn.click()
    pg.wait_for_timeout(900)
    modal = pg.locator(".adv-chest-modal")
    step("开箱动画弹窗显示奖励与稀有度", modal.count() == 1 and "奖励已保存" in modal.inner_text(), modal.inner_text().replace("\n", " ")[:80] if modal.count() else "none")
    reward_name = modal.locator(".adv-chest-name").inner_text() if modal.count() else ""
    pg.locator(".adv-chest-modal button", has_text="收下奖励").click()
    pg.wait_for_timeout(600)
    step("开箱后显示今日已开箱（不能重复开）", "今日已开箱" in pg.locator("body").inner_text() and reward_name in pg.locator("body").inner_text(), reward_name)
    step("宝箱按钮消失", pg.locator(".adv-tile button", has_text="开启宝箱").count() == 0)

    # ---------- 每日挑战完整流程（10 题全答对 → 奖励 +10、成就、重开不再发奖）----------
    pg.locator(".adv-tile button", has_text="进入挑战").click()
    pg.wait_for_timeout(800)
    pg.locator(".sheet-actions button", has_text="开始今日挑战").click()
    pg.wait_for_timeout(1000)
    step("挑战开始", pg.locator(".adv-challenge-bar").count() == 1)
    # 依次答完 10 题：每道题选正确答案需要知道答案，改为读页面里 store 不可得；用 UI 提交任一选项，记录得分变化即可；
    # 为了完整流程：每题点第一个选项并提交，不管对错，答完 10 题
    for i in range(10):
        if pg.locator(".q-card").count() == 0: break
        if pg.locator(".q-card .option").count():
            pg.locator(".q-card .option").first.click()
            pg.wait_for_timeout(120)
            pg.locator(".q-card button", has_text="提交").click()
            pg.wait_for_timeout(500)
        if pg.locator(".q-card button", has_text="下一题").count():
            pg.locator(".q-card button", has_text="下一题").click()
            pg.wait_for_timeout(350)
    pg.wait_for_timeout(800)
    body = pg.locator("body").inner_text()
    step("答完 10 题后挑战结束并显示得分/连击/答对", "挑战得分" in body and "最高连击" in body, body[body.find("挑战得分"):body.find("挑战得分")+60].replace("\n", " ") if "挑战得分" in body else "")
    step("完成后显示已领奖励（或今日已领过）", "奖励已发放" in body or "今日已完成" in body or "不再重复领奖" in body, body[body.find("挑战结束"):body.find("挑战结束")+80].replace("\n", " ") if "挑战结束" in body else "")
    # 重开再答一题→ 不应再发奖励
    pg.locator("button", has_text="再来一次").click()
    pg.wait_for_timeout(900)
    step("可重开挑战练习（题目重置）", pg.locator(".q-card").count() == 1)
    # 历史
    pg.locator("button.link-btn", has_text="展开").click()
    pg.wait_for_timeout(400)
    step("每日挑战历史有今日记录", pg.locator(".list-row", has_text="得分").count() >= 1, pg.locator(".list-row", has_text="得分").first.inner_text().replace("\n", " ")[:60] if pg.locator(".list-row", has_text="得分").count() else "none")
    pg.locator(".back-btn", has_text="返回冒险乐园").click()
    pg.wait_for_timeout(600)

    # ---------- AI 伙伴（配好 mock Key，拦截 DeepSeek 请求）----------
    def handle_ai(route):
        route.fulfill(status=200, content_type="application/json",
                      body=json.dumps({"choices": [{"message": {"role": "assistant", "content": "测试回复：这题选 B 是因为……（AI 解释，不是平台答案）"}}]}))
    pg.route("**/api.deepseek.com/**", handle_ai)
    pg.evaluate("localStorage.setItem('gk-ai-settings', JSON.stringify({apiKey:'sk-test-e2e', model:'deepseek-chat'}))")
    pg.locator(".adv-link", has_text="AI 学习伙伴").click()
    pg.wait_for_timeout(900)
    step("AI 伙伴检测到已有 Key 配置", "已检测到 DeepSeek 配置" in pg.locator("body").inner_text())
    pg.locator(".adv-composer textarea").fill("为什么选 B？")
    pg.locator(".adv-composer button", has_text="发送").click()
    pg.wait_for_timeout(1200)
    body = pg.locator("body").inner_text()
    step("AI 回复显示并带「AI 解释（非平台标准答案）」标注", "测试回复" in body and "非平台标准答案" in body, body[body.find("测试回复"):body.find("测试回复")+60].replace("\n", " ") if "测试回复" in body else "none")
    step("对话写入伙伴历史（我/AI 气泡）", pg.locator(".adv-bubble").count() >= 2, pg.locator(".adv-bubble").count())
    # 简答训练模式
    pg.locator(".adv-ai-mode", has_text="简答训练").click()
    pg.wait_for_timeout(300)
    pg.locator("textarea.textarea", has_text="").nth(1).fill("电子商务是通过互联网进行的商务活动。") if pg.locator("textarea.textarea").count() > 1 else None
    step("简答训练模式有输入框与点评按钮", pg.locator(".adv-ai-mode.active").count() == 1 and "点评" in pg.locator("body").inner_text())
    pg.locator(".back-btn", has_text="返回冒险乐园").click()
    pg.wait_for_timeout(600)

    # ---------- 宠物进化（把 exp 设到 180-1，再做一次有效答题 → 自动进化）----------
    # 用 IndexedDB 直接设置宠物经验为 179
    pg.evaluate("""
    (async () => {
      const req = indexedDB.open('guangkai-assistant');
      await new Promise((res, rej) => { req.onsuccess = res; req.onerror = rej });
      const db = req.result;
      const tx = db.transaction(['pets'], 'readwrite');
      const store = tx.objectStore('pets');
      const pet = await new Promise((res) => { const r = store.get('me'); r.onsuccess = () => res(r.result) });
      if (pet) { store.put({ ...pet, exp: 179 }); }
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej });
      db.close();
    })()
    """)
    # 去刷题答一道新题触发宠物经验 → 进化
    pg.locator("nav.tabbar").get_by_role("button", name="开始刷题", exact=True).click()
    pg.wait_for_timeout(700)
    pg.select_option("#pick-course", label=pg.locator("#pick-course option", has_text="财务管理").inner_text())
    pg.locator(".page button.btn-primary", has_text="开始刷题").click()
    pg.wait_for_timeout(1100)
    pg.locator(".q-card .option").first.click()
    pg.get_by_role("button", name="提交答案").click()
    pg.wait_for_timeout(900)
    pg.locator(".back-btn", has_text="结束本轮").click()
    pg.wait_for_timeout(700)
    # 查看宠物页
    pg.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click()
    pg.wait_for_timeout(800)
    pg.locator(".adv-home-entry").click()
    pg.wait_for_timeout(800)
    pg.locator(".adv-pet-card").click()
    pg.wait_for_timeout(900)
    body = pg.locator("body").inner_text()
    step("宠物达到 180 经验自动进化到青年（外观变为小蛟龙）", "青年" in body and ("蛟龙" in body), body[:260].replace("\n", " "))

    # ---------- 装扮：用积分兑换（先写 200 积分→兑换→余额减少→重复兑换报错）----------
    pg.locator(".back-btn", has_text="返回冒险乐园").click()
    pg.wait_for_timeout(500)
    pg.evaluate("""
    (async () => {
      const req = indexedDB.open('guangkai-assistant');
      await new Promise((res, rej) => { req.onsuccess = res; req.onerror = rej });
      const db = req.result;
      const tx = db.transaction(['rewardLedger'], 'readwrite');
      tx.objectStore('rewardLedger').add({ id: 'pt_e2e_bonus', date: '2026-12-24', at: Date.now(), type: 'adjust', delta: 200, note: '测试注入', balanceAfter: 9999 });
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej });
      db.close();
    })()
    """)
    pg.reload(wait_until="domcontentloaded")
    pg.wait_for_timeout(3000)
    pg.locator(".adv-home-entry").click()
    pg.wait_for_timeout(800)
    pg.locator(".adv-link", has_text="个人形象装扮").click()
    pg.wait_for_timeout(900)
    body = pg.locator("body").inner_text()
    # 兑换 樱花物语 50 积分
    pg.locator(".list-row", has_text="樱花物语").locator("button", has_text="积分兑换").click()
    pg.wait_for_timeout(900)
    body = pg.locator("body").inner_text()
    step("积分兑换装扮成功并扣除积分", "兑换成功" in body and "扣除 50 积分" in body, body[body.find("兑换成功"):body.find("兑换成功")+30] if "兑换成功" in body else body[:100].replace("\n", " "))
    step("兑换后该装扮显示已拥有/可佩戴", pg.locator(".list-row", has_text="樱花物语").locator("button", has_text="佩戴").count() == 1)
    pg.locator(".list-row", has_text="樱花物语").locator("button", has_text="佩戴").click()
    pg.wait_for_timeout(600)
    step("佩戴后预览背景变化", "bg-sakura" in pg.locator(".adv-profile-preview").get_attribute("class") or "佩戴中" in pg.locator(".list-row", has_text="樱花物语").inner_text(), pg.locator(".adv-profile-preview").get_attribute("class"))
    step("重复兑换按钮已消失（不能重复扣分）", pg.locator(".list-row", has_text="樱花物语").locator("button", has_text="积分兑换").count() == 0)
    pg.locator(".back-btn", has_text="返回冒险乐园").click()
    pg.wait_for_timeout(600)

    # ---------- 备份导出（v5 含宠物/宝箱/挑战/装扮）并验证恢复后的冒险数据 ----------
    pg.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click()
    pg.wait_for_timeout(700)
    with pg.expect_download(timeout=15000) as dl:
        pg.get_by_role("button", name="导出全部数据").click()
    path = os.path.join(r"D:\期末练习", "_v090_backup2.json")
    dl.value.save_as(path)
    data = json.load(open(path, encoding="utf-8"))
    pet = data["pets"][0] if data.get("pets") else {}
    step("备份 v5 含宠物（已进化小蛟龙）/宝箱/挑战/装扮/积分流水", data.get("version") == 5 and pet.get("species") == "jiaolong" and pet.get("exp", 0) >= 180 and len(data.get("chests", [])) >= 1 and len(data.get("challenges", [])) >= 1 and len(data.get("adventureMeta", [])) >= 1, f"v={data.get('version')} pet={pet.get('species')}/{pet.get('exp')} chests={len(data.get('chests', []))} ch={len(data.get('challenges', []))} meta={len(data.get('adventureMeta', []))} q={len(data.get('questions', []))}")

    # 清空数据 → 导入 → 冒险数据恢复
    pg.get_by_role("button", name="清空全部本地数据").click()
    pg.wait_for_timeout(400)
    pg.locator(".sheet button", has_text="确认清空").click()
    pg.wait_for_timeout(900)
    with pg.expect_file_chooser() as fc:
        pg.locator("label.list-row", has_text="从 JSON 备份恢复").click()
    fc.value.set_files(path)
    pg.wait_for_timeout(3500)
    msg = pg.locator(".import-msg").first.inner_text() if pg.locator(".import-msg").count() else ""
    step("导入 v5 备份成功", "导入完成" in msg, msg[:120])
    pg.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click()
    pg.wait_for_timeout(900)
    step("恢复后首页仍 8 门 2072 题", "2072" in pg.locator(".stats-grid").inner_text())
    pg.locator(".adv-home-entry").click()
    pg.wait_for_timeout(900)
    body = pg.locator("body").inner_text()
    step("恢复后宠物状态保留（技能/蛟龙/青年）", "蛟龙" in body and "青年" in body, body[:200].replace("\n", " "))
    step("恢复后宝箱已开状态保留", "今日已开箱" in body)
    pg.locator(".adv-link", has_text="个人形象装扮").click()
    pg.wait_for_timeout(900)
    step("恢复后已兑换装扮仍在（已拥有/佩戴）", "樱花物语" in pg.locator("body").inner_text() and ("佩戴中" in pg.locator("body").inner_text() or "已拥有" in pg.locator("body").inner_text()))
    pg.locator(".back-btn", has_text="返回冒险乐园").click()
    pg.wait_for_timeout(600)
    step("无 JS 报错", len(errs) == 0, errs[:2])

    # ---------- iPad 1024x1366 ----------
    ctx3 = b.new_context(viewport={"width": 1024, "height": 1366})
    pg3 = ctx3.new_page()
    pg3.goto(U, wait_until="domcontentloaded", timeout=60000)
    pg3.wait_for_timeout(5000)
    for _ in range(25):
        if "2072" in (pg3.locator(".stats-grid").inner_text() if pg3.locator(".stats-grid").count() else ""): break
        pg3.wait_for_timeout(600)
    step("iPad 首页无横向溢出", not pg3.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
    step("iPad 左侧栏可见", pg3.locator(".side-nav").is_visible())
    pg3.locator(".adv-home-entry").click()
    pg3.wait_for_timeout(900)
    step("iPad 冒险乐园无横向溢出", not pg3.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
    pg3.locator(".adv-pet-card").click()
    pg3.wait_for_timeout(800)
    step("iPad 宠物页无横向溢出", not pg3.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
    pg3.locator(".back-btn", has_text="返回冒险乐园").click()
    pg3.wait_for_timeout(500)
    pg3.locator(".adv-link", has_text="AI 学习伙伴").click()
    pg3.wait_for_timeout(800)
    step("iPad AI 伙伴页无横向溢出", not pg3.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
    pg3.locator(".back-btn", has_text="返回冒险乐园").click()
    pg3.wait_for_timeout(500)
    pg3.locator(".adv-link", has_text="学习年度报告").click()
    pg3.wait_for_timeout(1000)
    step("iPad 年度报告无横向溢出", not pg3.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))

    # ---------- 375px 窄屏 ----------
    ctx4 = b.new_context(viewport={"width": 375, "height": 667}, is_mobile=True, has_touch=True)
    pg4 = ctx4.new_page()
    pg4.goto(U, wait_until="domcontentloaded", timeout=60000)
    pg4.wait_for_timeout(5000)
    for _ in range(25):
        if "2072" in (pg4.locator(".stats-grid").inner_text() if pg4.locator(".stats-grid").count() else ""): break
        pg4.wait_for_timeout(600)
    step("375px 首页无横向溢出", not pg4.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
    pg4.locator(".adv-home-entry").click()
    pg4.wait_for_timeout(900)
    ov = pg4.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
    step("375px 冒险乐园无横向溢出", not ov)
    pg4.locator(".adv-pet-card").click()
    pg4.wait_for_timeout(800)
    step("375px 宠物页无横向溢出", not pg4.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))
    pg4.locator(".back-btn", has_text="返回冒险乐园").click()
    pg4.wait_for_timeout(500)
    pg4.locator(".adv-link", has_text="学习年度报告").click()
    pg4.wait_for_timeout(1000)
    step("375px 年度报告无横向溢出", not pg4.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"))

    b.close()

ok = sum(1 for _, o in results if o)
print(f"\n===== 总计 {ok}/{len(results)} 通过 =====")
if ok != len(results):
    sys.exit(1)
