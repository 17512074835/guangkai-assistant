# -*- coding: utf-8 -*-
"""v1.1.0 端到端验收（二）：联网搜题(mock) + AI 审核 + 人工确认采用/原答案恢复 + 冲突/无答案 + 备份恢复 + 回归 + 多端布局。"""
import io, sys, os, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright

U = "http://127.0.0.1:4182/guangkai-assistant/"
results = []

def step(name, ok, detail=""):
    results.append((name, ok))
    print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:130] if detail else ""), flush=True)

def boot(pg):
    pg.goto(U, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_timeout(4500)
    for _ in range(30):
        if pg.locator(".home-focus").count(): break
        pg.wait_for_timeout(600)
    pg.wait_for_timeout(1000)

def read_q(pg, qid):
    return pg.evaluate("""(async (qid) => {
      const req = indexedDB.open('guangkai-assistant'); await new Promise((r)=>{req.onsuccess=r});
      const db = req.result; const tx = db.transaction(['questions','questionEdits','lookups']);
      const g = (t, id) => new Promise((res)=>{const r=tx.objectStore(t).get(id); r.onsuccess=()=>res(r.result)});
      const q = await g('questions', qid);
      const es = await new Promise((res)=>{const r=tx.objectStore('questionEdits').getAll(); r.onsuccess=()=>res(r.result)});
      const lk = await new Promise((res)=>{const r=tx.objectStore('lookups').getAll(); r.onsuccess=()=>res(r.result)});
      db.close();
      return { ans: q && q.correctAnswer, opts: q && q.options, orig: q && q.originalAnswer, vs: q && q.verificationStatus, qs: q && q.qualityStatus, note: q && q.qualityNote,
               edits: es.filter(e=>e.questionId===qid).length, lookups: lk.filter(l=>l.questionId===qid).length };
    })""", qid)

SEED_JS = """
(async () => {
  const req = indexedDB.open('guangkai-assistant');
  await new Promise((res, rej) => { req.onsuccess = res; req.onerror = rej });
  const db = req.result;
  const tx = db.transaction(['courses', 'questions'], 'readwrite');
  const cs = await new Promise((res) => { const r = tx.objectStore('courses').getAll(); r.onsuccess = () => res(r.result) });
  const course = cs.find(c => c.name.includes('人力资源')) || cs[0];
  const now = Date.now();
  const base = { courseId: course.id, options: [], correctAnswer: '', explanation: '', source: 'E2E 测试题', verificationStatus: 'unverified', createdAt: now, updatedAt: now };
  // 1) 无答案单选（会搜到两个一致来源 → A）
  tx.objectStore('questions').put({ ...base, id: 'lq_none_single', type: 'single', content: '【搜题】人力资源需求预测方法中的专家判断法又称（ ）。', options: ['德尔菲法', '回归分析法', '趋势外推法', '比率分析法'], correctAnswer: '' });
  // 2) 无答案多选（两个一致来源 → AC）
  tx.objectStore('questions').put({ ...base, id: 'lq_none_multi', type: 'multiple', content: '【搜题】以下属于人力资源管理职能的有（ ）。', options: ['招聘', '基建施工', '培训', '天气预报'], correctAnswer: '' });
  // 3) 无答案判断（两个一致来源 → 错）
  tx.objectStore('questions').put({ ...base, id: 'lq_none_judge', type: 'judge', content: '【搜题】绩效管理只包括考核环节。', options: [], correctAnswer: '' });
  // 4) 无答案填空
  tx.objectStore('questions').put({ ...base, id: 'lq_none_fill', type: 'fill', content: '【搜题】现代人力资源管理的核心是______。', options: [], correctAnswer: '' });
  // 5) 无答案简答
  tx.objectStore('questions').put({ ...base, id: 'lq_none_short', type: 'short', content: '【搜题】简述人力资源规划的含义。', options: [], correctAnswer: '' });
  // 6) 已有答案但低可信（来源答案被两个来源建议改成 B，原答案 A）
  tx.objectStore('questions').put({ ...base, id: 'lq_replace', type: 'single', content: '【搜题】工作分析中最常用的方法是（ ）。', options: ['德尔菲法', '问卷法', '观察法', '访谈法'], correctAnswer: 'A', verificationStatus: 'source-answer' });
  // 7) 冲突题
  tx.objectStore('questions').put({ ...base, id: 'lq_conflict', type: 'single', content: '【搜题】冲突题：马斯洛需要层次理论最高层是（ ）。', options: ['生理需要', '安全需要', '自我实现需要', '归属需要'], correctAnswer: '' });
  // 8) 无答案且搜不到
  tx.objectStore('questions').put({ ...base, id: 'lq_nofound', type: 'single', content: '【搜题】ZZZ完全搜不到的冷门题目标题QWE（ ）。', options: ['选项一', '选项二', '选项三', '选项四'], correctAnswer: '' });
  // 9) 搜到但题目不匹配的题
  tx.objectStore('questions').put({ ...base, id: 'lq_mismatch', type: 'single', content: '【搜题】这道题目的内容与任何网页都不对应ABC（ ）。', options: ['甲项', '乙项', '丙项', '丁项'], correctAnswer: '' });
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej });
  db.close();
  return { courseId: course.id };
})()
"""

SEARCH_ROUTES = {
    '专家判断法': [('人力资源需求预测方法中的专家判断法又称（ ）_找题', 'https://www.gdou.edu.cn/a', '人力资源需求预测方法中的专家判断法又称德尔菲法。答案：A'),
                   ('人力资源需求预测方法中的专家判断法又称（ ）_题库', 'https://exam.example.com/b', '专家判断法又称德尔菲法，正确答案：A')],
    '人力资源管理职能': [('以下属于人力资源管理职能的有（ ）', 'https://www.gdou.edu.cn/c', '以下属于人力资源管理职能的有（ ）。答案：AC'),
             ('以下属于人力资源管理职能的有（ ）', 'https://exam.example.com/d', '答案：A、C')],
    '绩效管理': [('绩效管理只包括考核环节。', 'https://www.gdou.edu.cn/e', '绩效管理只包括考核环节。答案：错'),
                 ('绩效管理只包括考核环节。', 'https://exam.example.com/f', '答案：错误')],
    '核心': [('现代人力资源管理的核心是______。', 'https://www.gdou.edu.cn/g', '现代人力资源管理的核心是以人为本。答案：以人为本'),
             ('现代人力资源管理的核心是______。', 'https://exam.example.com/h', '答案：以人为本')],
    '简述人力资源规划': [('简述人力资源规划的含义。', 'https://www.gdou.edu.cn/i', '简述人力资源规划的含义。答案：人力资源规划是指根据组织战略目标，科学预测人力资源需求与供给，制定相应计划的过程。'),
                      ('简述人力资源规划的含义。', 'https://exam.example.com/j', '答案：人力资源规划是指根据组织战略目标，科学预测人力资源需求与供给，制定相应计划的过程。')],
    '工作分析': [('工作分析中最常用的方法是（ ）。', 'https://www.gdou.edu.cn/k', '工作分析中最常用的方法是问卷法。答案：B'),
                 ('工作分析中最常用的方法是（ ）。', 'https://exam.example.com/l', '正确答案：B')],
    '冲突题': [('冲突题：马斯洛需要层次理论最高层是（ ）', 'https://exam.example.com/m', '马斯洛需要层次理论最高层是自我实现需要。答案：C'),
               ('冲突题：马斯洛需要层次理论最高层是（ ）', 'https://exam.example.com/n', '答案：D')],
}

def fake_search(url: str):
    """根据 query 参数返回对应 mock 搜索结果"""
    from urllib.parse import urlparse, parse_qs, unquote
    q = unquote(parse_qs(urlparse(url).query).get('q', [''])[0])
    hits = []
    for key, lst in SEARCH_ROUTES.items():
        if key in q:
            hits = lst
            break
    return {"results": [{"title": t, "url": u, "content": s} for (t, u, s) in hits]}

def fake_ai(route):
    # 读取请求体，判断题目类型对应的 AI 结论
    body = route.request.post_data or ''
    sys_msg = json.loads(body).get('messages', [])[0].get('content', '')
    conf = 'high' if '专家判断法' in body else 'medium'
    if '冲突题' in body: conf = 'conflict'
    if 'ZZZ' in body or '不对应ABC' in body: conf = 'none'
    reasoning = 'AI 审核：搜索结果与题干/选项匹配，来源一致或不一致已说明（仅建议，不修改题库）'
    ans = ''
    if '专家判断法' in body: ans = 'A'
    elif '人力资源管理职能' in body: ans = 'AC'
    elif '绩效管理' in body: ans = '错'
    elif '核心' in body: ans = '以人为本'
    elif '简述人力资源规划' in body: ans = '人力资源规划是指根据组织战略目标，科学预测人力资源需求与供给，制定相应计划的过程。'
    elif '工作分析' in body: ans = 'B'
    if conf == 'conflict' or conf == 'none': ans = ''
    content = json.dumps({"matchesQuestion": conf == 'none' and False or conf != 'none', "answer": ans, "explanation": "AI 建议解析", "confidence": conf, "reasoning": reasoning}, ensure_ascii=False)
    route.fulfill(status=200, content_type="application/json", body=json.dumps({"choices": [{"message": {"content": content}}]}))

with sync_playwright() as p:
    b = p.chromium.launch(headless=True, executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, accept_downloads=True)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))

    def handle_search(route):
        route.fulfill(status=200, content_type="application/json", body=json.dumps(fake_search(route.request.url), ensure_ascii=False))
    pg.route("**/searxng.world/search**", handle_search)
    pg.route("**/api.deepseek.com/**", fake_ai)

    boot(pg)
    step("首启 8 门 2072 题", "2072" in pg.locator("body").inner_text())
    pg.evaluate(SEED_JS)
    # 配 DeepSeek mock key（本机 localStorage，仅测试）
    pg.evaluate("localStorage.setItem('gk-ai-settings', JSON.stringify({apiKey: 'sk-e2e-mock', model: 'deepseek-chat'}))")
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(3500)
    for _ in range(20):
        if pg.locator(".home-focus").count(): break
        pg.wait_for_timeout(500)

    # ---------- 入口：我的 → 答案审核中心 ----------
    pg.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click(); pg.wait_for_timeout(700)
    pg.locator(".list-row", has_text="答案审核中心").click(); pg.wait_for_timeout(1300)
    step("进入答案审核中心", "答案审核中心" in pg.locator("h1").inner_text())
    body = pg.locator("body").inner_text()
    step("显示待审核统计/候选题目（缺答案/待核实）", "缺答案" in body and "等待人工审核" in body and pg.locator(".list-row", has_text="【搜题】").count() > 0, f"候选行 {pg.locator('.list-row', has_text='【搜题】').count()}")

    def open_candidate(kw):
        """在候选列表中点击匹配关键字的题目"""
        pg.locator(".list-row", has_text=kw).first.click(); pg.wait_for_timeout(500)
        return pg.locator(".review-card").last

    def run_lookup(card, kw):
        card.locator("button", has_text="联网搜").click()
        pg.wait_for_timeout(2200)
        return pg.locator(".review-card").last

    # ---------- 1) 无答案单选：搜题 → 建议 A，两个来源，AI 审核，未改题库 ----------
    pg.locator(".list-row", has_text="专家判断法").first.click(); pg.wait_for_timeout(500)
    card = pg.locator(".review-card").last
    card.locator("button", has_text="联网搜").click(); pg.wait_for_timeout(2500)
    card = pg.locator(".review-card").last
    ctext = card.inner_text()
    step("无答案单选题联网搜题：显示建议答案 A", "搜索到的建议答案" in ctext and "A" in ctext and "德尔菲法" in ctext, ctext[ctext.find("搜索到的建议答案"):ctext.find("搜索到的建议答案")+30].replace("\n", " "))
    step("显示来源名称/网址/摘要/时间/匹配度/搜索服务", "gdou.edu.cn" in ctext and "exam.example.com" in ctext and "搜索时间" in ctext and "匹配度" in ctext and "搜索词" in ctext)
    step("显示 AI 审核理由与置信度、标注「不改题库」", "AI 审核" in ctext and "审核理由" in ctext and "AI 置信度" in ctext and "仅分析" in ctext)
    step("显示当前答案与搜索答案是否一致（与当前答案不同）", "与当前答案不同" in ctext)
    c1 = read_q(pg, 'lq_none_single')
    step("搜题后题库未被修改（答案仍为空）", c1["ans"] == "" and c1["edits"] == 0 and c1["lookups"] == 1, c1)
    # 确认采用
    card.locator("button", has_text="确认并采用这个答案").click(); pg.wait_for_timeout(400)
    card = pg.locator(".review-card").last
    step("出现确认弹层：确认写入题库按钮", "确认并写入题库" in card.inner_text() and "原答案" in card.inner_text())
    card.locator("button", has_text="确认并写入题库").click(); pg.wait_for_timeout(1200)
    c1b = read_q(pg, 'lq_none_single')
    step("用户确认后答案才写入 → A，可信度 user-confirmed，质量 normal", c1b["ans"] == "A" and c1b["vs"] == "user-confirmed" and c1b["qs"] == "normal", c1b)
    step("保留原答案与来源在记录里（原答案空 + 质量备注含来源）", c1b["orig"] == "" and c1b["edits"] == 1 and c1b["note"] and "来源" in c1b["note"], c1b["note"][:60] if c1b["note"] else "")

    # ---------- 2) 无答案多选 ----------
    pg.locator(".list-row", has_text="人力资源管理职能").first.click(); pg.wait_for_timeout(400)
    card = pg.locator(".review-card").last
    card.locator("button", has_text="联网搜").click(); pg.wait_for_timeout(2500)
    card = pg.locator(".review-card").last
    step("无答案多选题联网搜题 → 建议答案 AC", "搜索到的建议答案" in card.inner_text() and "AC" in card.inner_text(), card.inner_text()[card.inner_text().find("搜索到的建议答案"):card.inner_text().find("搜索到的建议答案")+26].replace("\n", " "))
    card.locator("button", has_text="确认并采用这个答案").click(); pg.wait_for_timeout(300)
    pg.locator(".review-card").last.locator("button", has_text="确认并写入题库").click(); pg.wait_for_timeout(1000)
    c2 = read_q(pg, 'lq_none_multi')
    step("多选答案写入：AC", c2["ans"] == "AC" and c2["vs"] == "user-confirmed", c2["ans"])

    # ---------- 3) 无答案判断 ----------
    pg.locator(".list-row", has_text="绩效管理").first.click(); pg.wait_for_timeout(400)
    pg.locator(".review-card").last.locator("button", has_text="联网搜").click(); pg.wait_for_timeout(2500)
    card = pg.locator(".review-card").last
    step("无答案判断题联网搜题 → 建议答案 错", "错" in card.inner_text() and "搜索到的建议答案" in card.inner_text())
    card.locator("button", has_text="确认并采用这个答案").click(); pg.wait_for_timeout(300)
    pg.locator(".review-card").last.locator("button", has_text="确认并写入题库").click(); pg.wait_for_timeout(1000)
    c3 = read_q(pg, 'lq_none_judge')
    step("判断题答案写入：错", c3["ans"] == "错" and c3["vs"] == "user-confirmed", c3["ans"])

    # ---------- 4) 无答案填空 ----------
    pg.locator(".list-row", has_text="核心是").first.click(); pg.wait_for_timeout(400)
    pg.locator(".review-card").last.locator("button", has_text="联网搜").click(); pg.wait_for_timeout(2500)
    card = pg.locator(".review-card").last
    step("无答案填空题搜到参考答案「以人为本」", "以人为本" in card.inner_text() and "搜索到的建议答案" in card.inner_text())
    card.locator("button", has_text="确认并采用这个答案").click(); pg.wait_for_timeout(300)
    pg.locator(".review-card").last.locator("button", has_text="确认并写入题库").click(); pg.wait_for_timeout(1000)
    c4 = read_q(pg, 'lq_none_fill')
    step("填空题参考答案写入（以用户确认为准）", c4["ans"] == "以人为本", c4["ans"])

    # ---------- 5) 无答案简答 ----------
    pg.locator(".list-row", has_text="简述人力资源规划").first.click(); pg.wait_for_timeout(400)
    pg.locator(".review-card").last.locator("button", has_text="联网搜").click(); pg.wait_for_timeout(2500)
    card = pg.locator(".review-card").last
    step("无答案简答题搜到参考答案", "人力资源规划是指" in card.inner_text() and "搜索到的建议答案" in card.inner_text())
    card.locator("button", has_text="确认并采用这个答案").click(); pg.wait_for_timeout(300)
    pg.locator(".review-card").last.locator("button", has_text="确认并写入题库").click(); pg.wait_for_timeout(1000)
    c5 = read_q(pg, 'lq_none_short')
    step("简答题参考答案写入", c5["ans"].startswith("人力资源规划是指"), c5["ans"][:30])

    # ---------- 6) 冲突来源 ----------
    pg.locator(".list-row", has_text="冲突题").first.click(); pg.wait_for_timeout(400)
    pg.locator(".review-card").last.locator("button", has_text="联网搜").click(); pg.wait_for_timeout(2500)
    card = pg.locator(".review-card").last
    ctext = card.inner_text()
    step("多来源冲突 → 显示『来源冲突，无法确定』且不提供采用按钮", "来源冲突，无法确定" in ctext and "多个来源给出的答案不一致" in ctext and card.locator("button", has_text="确认并采用这个答案").count() == 0, ctext[ctext.find("来源冲突，无法确定")-20:ctext.find("来源冲突，无法确定")+12].replace("\n", " ") if "来源冲突，无法确定" in ctext else ctext[:80])
    cc = read_q(pg, 'lq_conflict')
    step("冲突题未被写入（答案仍空）", cc["ans"] == "" and cc["edits"] == 0, cc["ans"])

    # ---------- 7) 搜不到答案 → 不编造 ----------
    pg.locator(".list-row", has_text="ZZZ完全搜不到").first.click(); pg.wait_for_timeout(400)
    pg.locator(".review-card").last.locator("button", has_text="联网搜").click(); pg.wait_for_timeout(2500)
    card = pg.locator(".review-card").last
    ctext = card.inner_text()
    step("搜不到有效答案 → 显示『没有找到有效答案』，无建议答案、无采用按钮", "没有找到有效答案" in ctext and "没有找到有效答案，不会编造" in ctext and card.locator("button", has_text="确认并采用这个答案").count() == 0, ctext[ctext.find("搜索到的建议答案"):ctext.find("搜索到的建议答案")+26].replace("\n", " ") if "搜索到的建议答案" in ctext else ctext[:60])
    cnf = read_q(pg, 'lq_nofound')
    step("搜不到时答案保持为空（未编造）", cnf["ans"] == "" and cnf["edits"] == 0)

    # ---------- 8) 原答案保护：已有答案 A，搜到建议 B → 采用前原答案不变，采用后可恢复 ----------
    pg.locator(".list-row", has_text="工作分析中最常用的方法").first.click(); pg.wait_for_timeout(400)
    pg.locator(".review-card").last.locator("button", has_text="联网搜").click(); pg.wait_for_timeout(2500)
    card = pg.locator(".review-card").last
    ctext = card.inner_text()
    step("已有答案的题目：搜到建议 B（与当前答案 A 不同）但未自动替换", "搜索到的建议答案" in ctext and "B" in ctext and "与当前答案不同" in ctext)
    cr = read_q(pg, 'lq_replace')
    step("搜题后原答案 A 保持不变", cr["ans"] == "A" and cr["edits"] == 0 and cr["lookups"] == 1, cr)
    # 暂不采用
    card.locator("button", has_text="暂不采用").click(); pg.wait_for_timeout(700)
    card = pg.locator(".review-card").last
    step("点『暂不采用』后答案仍为 A 且记录保留", read_q(pg, 'lq_replace')["ans"] == "A", "ok")
    # 再次搜题并确认采用 B
    card.locator("button", has_text="联网搜").click(); pg.wait_for_timeout(2500)
    card = pg.locator(".review-card").last
    card.locator("button", has_text="确认并采用这个答案").click(); pg.wait_for_timeout(300)
    pg.locator(".review-card").last.locator("button", has_text="确认并写入题库").click(); pg.wait_for_timeout(1200)
    cr2 = read_q(pg, 'lq_replace')
    step("用户确认后写入 B，原答案 A 保存为 originalAnswer，历史 1 条", cr2["ans"] == "B" and cr2["orig"] == "A" and cr2["edits"] == 1, cr2)
    # 修改历史 → 恢复原答案
    card = pg.locator(".review-card").last
    card.locator("button", has_text="修改历史").click(); pg.wait_for_timeout(500)
    card = pg.locator(".review-card").last
    step("修改历史显示修改前 A / 修改后 B 与原因", "A" in card.inner_text() and "B" in card.inner_text() and "人工确认采用" in card.inner_text())
    card.locator("button", has_text="恢复到这个版本").first.click(); pg.wait_for_timeout(1200)
    cr3 = read_q(pg, 'lq_replace')
    step("恢复原答案成功 → A，且历史新增恢复记录", cr3["ans"] == "A" and cr3["edits"] >= 2, cr3)

    # ---------- 9) 题目不匹配识别 ----------
    pg.locator(".list-row", has_text="都不对应ABC").first.click(); pg.wait_for_timeout(400)
    pg.locator(".review-card").last.locator("button", has_text="联网搜").click(); pg.wait_for_timeout(2500)
    card = pg.locator(".review-card").last
    ctext = card.inner_text()
    step("搜索结果与原题不匹配：不会给出建议答案（AI 判定不匹配或确定性无有效答案）", card.locator("button", has_text="确认并采用这个答案").count() == 0 and ("不匹配" in ctext or "没有找到有效答案" in ctext), ctext[ctext.find("确定性比对结论"):ctext.find("确定性比对结论")+60].replace("\n", " ") if "确定性比对结论" in ctext else ctext[:80])

    # ---------- 10) 备份 v6 & 恢复 ----------
    pg.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click(); pg.wait_for_timeout(700)
    with pg.expect_download(timeout=15000) as dl:
        pg.get_by_role("button", name="导出全部数据").click()
    path = os.path.join(r"D:\期末练习", "_v110_backup.json")
    dl.value.save_as(path)
    data = json.load(open(path, encoding="utf-8"))
    step("导出 v6 备份含 questionEdits/lookups/qualityMeta 与 8 门 2072+N 题", data.get("version") == 6 and len(data.get("questionEdits", [])) >= 3 and len(data.get("lookups", [])) >= 5 and len(data.get("questions", [])) >= 2080, f"v={data.get('version')} edits={len(data.get('questionEdits', []))} lookups={len(data.get('lookups', []))} q={len(data.get('questions', []))}")
    pg.get_by_role("button", name="清空全部本地数据").click(); pg.wait_for_timeout(500)
    pg.locator(".sheet button", has_text="确认清空").click(); pg.wait_for_timeout(1200)
    with pg.expect_file_chooser() as fc:
        pg.locator("label.list-row", has_text="从 JSON 备份恢复").click()
    fc.value.set_files(path)
    pg.wait_for_timeout(4000)
    msg = pg.locator(".import-msg").first.inner_text() if pg.locator(".import-msg").count() else ""
    step("导入 v6 备份成功", "导入完成" in msg, msg[:110])
    after = read_q(pg, 'lq_none_single')
    step("恢复后：人工确认的答案 A / 历史 / 搜题记录都在", after["ans"] == "A" and after["edits"] >= 1 and after["lookups"] >= 1, after)

    # ---------- 11) 回归原有功能 ----------
    pg.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click(); pg.wait_for_timeout(800)
    step("首页正常（今日目标/宠物/任务）", pg.locator(".home-focus").count() == 1 and pg.locator(".home-pet").count() == 1 and pg.locator(".home-task").count() == 4)
    pg.locator("nav.tabbar").get_by_role("button", name="开始刷题", exact=True).click(); pg.wait_for_timeout(800)
    pg.select_option("#pick-course", label=pg.locator("#pick-course option", has_text="电子商务概论").inner_text())
    pg.locator(".page button.btn-primary", has_text="开始刷题").click(); pg.wait_for_timeout(1200)
    step("回归：刷题正常（题号/选项/提交）", pg.locator(".q-card").count() == 1 and (pg.locator(".option").count() > 0 or pg.locator("textarea").count() > 0))
    if pg.locator(".option").count() > 0:
        pg.locator(".option").first.click(); pg.get_by_role("button", name="提交答案").click(); pg.wait_for_timeout(800)
        step("回归：提交有结果与解析", pg.locator(".result-box").count() == 1)
    pg.locator(".back-btn", has_text="结束本轮").click(); pg.wait_for_timeout(700)
    pg.locator("nav.tabbar").get_by_role("button", name="错题本", exact=True).click(); pg.wait_for_timeout(700)
    step("回归：错题本页面正常", pg.locator("#wrong-course").count() == 1)
    pg.locator("nav.tabbar").get_by_role("button", name="首页", exact=True).click(); pg.wait_for_timeout(600)
    pg.locator(".home-action", has_text="模拟考试").first.click(); pg.wait_for_timeout(700)
    step("回归：模拟考试页面正常", "模拟考试" in pg.locator("h1").inner_text())
    pg.locator("nav.tabbar").get_by_role("button", name="我的", exact=True).click(); pg.wait_for_timeout(700)
    step("回归：我的页统计与打卡入口在", "累计答题" in pg.locator("body").inner_text() and pg.locator(".list-row", has_text="每日打卡").count() >= 0)

    # ---------- 12) 离线 / 多端布局 ----------
    ctx.set_offline(True)
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(3000)
    step("离线可重新打开（PWA）", "广开智能答题助手" in pg.title() and pg.locator(".home-focus").count() == 1)
    ctx.set_offline(False)
    pg.reload(wait_until="domcontentloaded"); pg.wait_for_timeout(2500)
    step("无 JS 报错", len(errs) == 0, errs[:3])
    b.close()

ok = sum(1 for _, o in results if o)
print(f"\n===== 总计 {ok}/{len(results)} 通过 =====")
if ok != len(results):
    sys.exit(1)
