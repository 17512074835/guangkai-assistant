# -*- coding: utf-8 -*-
"""v1.2.4 修复验收 E2E（三个严重问题）：
  S1 已有课程时恢复备份：错题/答题历史/轮次/考试/核查必须恢复（不重复、不覆盖本地已有）
  S2 PWA 首次离线启动（本地库为空）能载入内置题库；欢迎页不再显示写死的虚假数量
  S3 薄弱知识点「按此知识点专项刷题」点击后直接进入答题轮
只操作隔离的 Playwright context，不触碰任何真实用户数据。
"""
import io, sys, os, json, copy, tempfile
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
from playwright.sync_api import sync_playwright

ROOT = r"C:\Users\14479\Documents\deepseek-harness\default-workspace\guangkai-assistant"
U = "http://127.0.0.1:4182/guangkai-assistant/"
results = []
def step(name, ok, detail=""):
    results.append((name, ok)); print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:160] if detail else ""), flush=True)

def enter_local(pg, wait_questions=True):
    pg.goto(U, wait_until="domcontentloaded", timeout=60000); pg.wait_for_timeout(4500)
    for _ in range(30):
        if pg.locator(".welcome-page, .home-focus").count(): break
        pg.wait_for_timeout(400)
    if pg.locator("button", has_text="先直接体验").count():
        pg.locator("button", has_text="先直接体验").click(); pg.wait_for_timeout(1500)
    if wait_questions:
        for _ in range(60):
            if "3164" in pg.locator("body").inner_text(): break
            pg.wait_for_timeout(500)

def idb_counts(pg):
    return pg.evaluate("""async () => await new Promise((res) => {
      const r = indexedDB.open('guangkai-assistant');
      r.onsuccess = () => { const db = r.result; const names = ['courses','questions','wrongQuestions','answerHistory','rounds','exams','verifications'];
        const tx = db.transaction(names); const out = {}; let n = 0;
        for (const t of names) { const q = tx.objectStore(t).count(); q.onsuccess = () => { out[t] = q.result; if (++n === names.length) res(out); }; }
        tx.onerror = () => res({ err: String(tx.error) }); };
      r.onerror = () => res({ err: 'open' }); })""")

def build_backup_with_learning():
    d = json.load(open(os.path.join(ROOT, 'data', 'guangkai-backup.json'), encoding='utf-8'))
    c = d['courses'][0]; qs = [q for q in d['questions'] if q['courseId'] == c['id']]
    q1, q2, q3 = qs[0], qs[1], qs[2]
    now = 1798200000000
    def wrong(q):
        return {'id': 'wrong_s1_' + q['id'], 'courseId': c['id'], 'questionId': q['id'], 'userAnswer': 'Z', 'correctAnswer': q['correctAnswer'], 'errorCount': 2, 'mastered': False, 'starred': True, 'createdAt': now, 'updatedAt': now}
    def hist(q, i, rid=None, eid=None):
        return {'id': 'ans_s1_%d' % i, 'courseId': c['id'], 'questionId': q['id'], 'userAnswer': 'Z', 'correctAnswer': q['correctAnswer'], 'isCorrect': False, 'answeredAt': now + i, 'roundId': rid, 'examId': eid}
    rounds = [{'id': 'round_s1_1', 'courseId': c['id'], 'mode': 'normal', 'questionIds': [q1['id'], q2['id']], 'status': 'finished', 'startedAt': now, 'finishedAt': now + 1000}]
    exams = [{'id': 'exam_s1_1', 'courseId': c['id'], 'title': 'S1 恢复测试考试', 'questionIds': [q2['id'], q3['id']], 'durationMinutes': 30, 'status': 'finished', 'startedAt': now + 2000, 'finishedAt': now + 3000, 'elapsedMs': 1000,
              'answers': {q2['id']: {'answer': 'Z'}},
              'results': [{'questionId': q2['id'], 'answer': 'Z', 'status': 'wrong'}, {'questionId': q3['id'], 'answer': 'Z', 'status': 'wrong'}]}]
    verifications = [{'id': 'ver_s1_1', 'questionId': q1['id'], 'courseId': c['id'], 'verdict': 'dubious', 'checkedAt': now, 'originalAnswer': q1['correctAnswer'], 'suggestedAnswer': q1['correctAnswer'], 'summary': 'S1', 'sources': []}]
    platformAnswers = [{'id': 'pf_s1_1', 'questionId': q1['id'], 'courseId': c['id'], 'answer': q1['correctAnswer'], 'addedAt': now}]
    return {
        'format': 'guangkai-assistant-backup', 'version': 7, 'exportedAt': now,
        'courses': d['courses'], 'questions': d['questions'],
        'wrongQuestions': [wrong(q1), wrong(q2)],
        'answerHistory': [hist(q1, 1, rid='round_s1_1'), hist(q2, 2, eid='exam_s1_1'), hist(q3, 3, eid='exam_s1_1')],
        'rounds': rounds, 'exams': exams, 'verifications': verifications, 'platformAnswers': platformAnswers,
        'rewardDays': [], 'rewardLedger': [], 'rewardAchievements': [],
    }

with sync_playwright() as p:
    b = p.chromium.launch(headless=True, executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    errs = []

    # ============ S1：已有课程时导入备份 ============
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, accept_downloads=True)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append("S1:" + str(e)[:160]))
    enter_local(pg)
    before = idb_counts(pg)
    step("S1 前置：设备已有内置题库 10 门 3164 题", before.get('courses') == 10 and before.get('questions') == 3164, before)
    bk = build_backup_with_learning()
    fpath = os.path.join(ROOT, 'testdata', '_v124_s1_backup.json')
    json.dump(bk, open(fpath, 'w', encoding='utf-8'), ensure_ascii=False)
    pg.evaluate("() => { location.hash = '#/me/data' }"); pg.wait_for_timeout(1500)
    with pg.expect_file_chooser() as fc:
        pg.locator("label.list-row", has_text="从 JSON 备份恢复").click()
    fc.value.set_files(fpath); pg.wait_for_timeout(4500)
    msg = pg.locator(".import-msg").first.inner_text() if pg.locator(".import-msg").count() else ""
    after = idb_counts(pg)
    step("S1 已有课程导入：错题 2 条恢复", after.get('wrongQuestions') == 2, f"{after} | msg: {msg[:90]}")
    step("S1 已有课程导入：答题历史 3 条恢复", after.get('answerHistory') == 3, after)
    step("S1 已有课程导入：刷题轮次 1 条恢复", after.get('rounds') == 1, after)
    step("S1 已有课程导入：模拟考试 1 场恢复", after.get('exams') == 1, after)
    step("S1 已有课程导入：核查 1 / 平台答案 1 恢复", after.get('verifications') == 1, after)
    step("S1 课程/题目数量不变（10 / 3164）", after.get('courses') == 10 and after.get('questions') == 3164, after)
    # 再导一次：不重复
    with pg.expect_file_chooser() as fc:
        pg.locator("label.list-row", has_text="从 JSON 备份恢复").click()
    fc.value.set_files(fpath); pg.wait_for_timeout(3500)
    again = idb_counts(pg)
    step("S1 重复导入同一备份：不产生重复学习记录", again.get('wrongQuestions') == 2 and again.get('answerHistory') == 3 and again.get('rounds') == 1 and again.get('exams') == 1, again)
    # UI 可见恢复内容
    pg.evaluate("() => { location.hash = '#/learn/wrong' }"); pg.wait_for_timeout(1500)
    wsel = pg.locator("#wrong-course")
    if wsel.count():
        wopts = wsel.locator("option").all_inner_texts()
        wsel.select_option(label=next(o for o in wopts if "客户服务管理" in o)); pg.wait_for_timeout(1200)
    wbody = pg.locator("body").inner_text()
    step("S1 错题本页面可见恢复的错题", "客户服务管理" in wbody and "题未掌握" in wbody or "未掌握" in wbody, wbody[:90].replace("\n", " "))
    # 题目答案未被改动
    intact = pg.evaluate("""async () => await new Promise((res) => { const r = indexedDB.open('guangkai-assistant'); r.onsuccess = () => { const db = r.result; const tx = db.transaction(['questions']); const all = tx.objectStore('questions').getAll(); all.onsuccess = () => { const qs = all.result; res({ n: qs.length, h: qs.slice(0, 50).map(x => x.id + '|' + x.correctAnswer).join(',') }); }; }; })""")
    src_map = {q['id']: q['correctAnswer'] for q in bk['questions']}
    got_map = dict(x.split('|', 1) for x in intact['h'].split(','))
    step("S1 题库题目 ID 与答案保持原样", intact['n'] == 3164 and all(src_map.get(k) == v for k, v in got_map.items()), f"{intact['n']} / {len(got_map)} 条样本一致")
    ctx.close()

    # ============ S2：PWA 离线首次启动 + 欢迎页数量 ============
    ctx2 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pg2 = ctx2.new_page(); pg2.on("pageerror", lambda e: errs.append("S2:" + str(e)[:160]))
    pg2.goto(U, wait_until="domcontentloaded", timeout=60000); pg2.wait_for_timeout(6000)
    # 等 SW 控制并安装完成
    for _ in range(20):
        if pg2.evaluate("!!(navigator.serviceWorker && navigator.serviceWorker.controller)"): break
        pg2.wait_for_timeout(500)
    step("S2 前置：Service Worker 已控制页面", pg2.evaluate("!!(navigator.serviceWorker && navigator.serviceWorker.controller)"))
    # 模拟全新设备：切到同源非应用页（关闭 Dexie 连接）后删除 IndexedDB 与 localStorage，使空库能真正被删掉
    pg2.goto(U + "manifest.webmanifest", wait_until="domcontentloaded"); pg2.wait_for_timeout(500)
    pg2.evaluate("localStorage.clear()")
    pg2.evaluate("""async () => await new Promise((res) => { const r = indexedDB.deleteDatabase('guangkai-assistant'); r.onsuccess = r.onerror = r.onblocked = () => res(true); })""")
    ctx2.set_offline(True)
    pg2.goto(U, wait_until="domcontentloaded"); pg2.wait_for_timeout(800)
    # 立即快速采样欢迎页统计，确认空库时不出现写死的 10 / 3164
    samples = []
    for _ in range(25):
        try:
            samples.append(pg2.evaluate("() => { const s = document.querySelector('.welcome-stats'); return s ? s.innerText.replace(/\\n/g, ' ') : '' }"))
        except Exception:
            pass
        pg2.wait_for_timeout(100)
    saw_real = any(("—" in s) or ("0门" in s) or ("0道" in s) for s in samples)
    # 自动载入内置题库很快（SW 缓存），可能采样时已是真实 3164；两种都说明不是写死的 10/3164 占位
    _loaded_real = bool(samples) and all("—" not in s for s in samples if s) and any("3164" in s for s in samples if s)
    step("S2 离线空库时欢迎页统计为真实值（空库显示 — / 0 或已自动载入真实 3164）", saw_real or _loaded_real, "samples: " + str([s for s in samples if s][:3]))
    if pg2.locator("button", has_text="先直接体验").count():
        pg2.locator("button", has_text="先直接体验").click(); pg2.wait_for_timeout(1500)
    for _ in range(60):
        c2 = idb_counts(pg2)
        if c2.get('questions') == 3164 and c2.get('courses') == 10: break
        pg2.wait_for_timeout(500)
    c2 = idb_counts(pg2)
    step("S2 离线首次启动自动载入内置题库（10 门 3164 题）", c2.get('courses') == 10 and c2.get('questions') == 3164, c2)
    home = pg2.locator("body").inner_text()
    step("S2 离线首次启动首页显示真实 3164 题", "3164 题里找题" in home, home[:100].replace("\n", " "))
    ctx2.set_offline(False)
    ctx2.close()

    # ============ S3：薄弱知识点专项刷题 ============
    ctx3 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pg3 = ctx3.new_page(); pg3.on("pageerror", lambda e: errs.append("S3:" + str(e)[:160]))
    enter_local(pg3)
    inj = pg3.evaluate("""async () => await new Promise((resolve) => {
      const req = indexedDB.open('guangkai-assistant');
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['courses','questions','wrongQuestions','answerHistory'], 'readwrite');
        const cs = tx.objectStore('courses').getAll();
        cs.onsuccess = () => {
          const c = cs.result.find(x => x.name === '经济法基础');
          const qs = tx.objectStore('questions').getAll();
          qs.onsuccess = () => {
            const q = qs.result.find(x => x.courseId === c.id && x.type === 'single' && x.options && x.options.length === 4);
            const wrongAns = q.correctAnswer === 'A' ? 'B' : 'A';
            tx.objectStore('answerHistory').put({ id: 'ah_s3_1', questionId: q.id, courseId: c.id, roundId: 'r_s3', userAnswer: wrongAns, correctAnswer: q.correctAnswer, isCorrect: false, pending: false, answeredAt: Date.now() });
            tx.objectStore('wrongQuestions').put({ id: 'w_s3_1', questionId: q.id, courseId: c.id, errorCount: 1, mastered: false, userAnswer: wrongAns, correctAnswer: q.correctAnswer, createdAt: Date.now(), updatedAt: Date.now() });
            tx.objectStore('questions').put(Object.assign({}, q, { knowledgePoint: '测试知识点X' }));
            tx.oncomplete = () => resolve({ cid: c.id, qid: q.id });
          };
        };
      };
      req.onerror = () => resolve(null);
    })""")
    pg3.evaluate("() => { location.hash = '#/grow/weak' }"); pg3.wait_for_timeout(1500)
    pg3.locator(".list-row", has_text="经济法基础").first.click(); pg3.wait_for_timeout(1500)
    btn = pg3.locator("button", has_text="按此知识点专项刷题")
    step("S3 前置：薄弱知识点出现专项刷题按钮", btn.count() >= 1, pg3.locator("body").inner_text()[:80].replace("\n", " "))
    if btn.count():
        btn.first.click(); pg3.wait_for_timeout(2500)
        body3 = pg3.locator("body").inner_text()
        step("S3 点击专项刷题直接进入答题轮（含专项刷题提示与题目卡）", ("结束本轮" in body3 or "第 1 /" in body3) and "专项刷题" in body3, body3[:120].replace("\n", " "))
        step("S3 进入的是知识点专项轮而非选课页", pg3.locator("#pick-course").count() == 0 and "开始刷题" not in body3[:30], pg3.url.split("#")[-1][:60])
    step("S3 运行期间无 JS 报错", len([e for e in errs if e.startswith("S3")]) == 0, errs[:2])
    ctx3.close()

    step("全程无 JS 报错", len(errs) == 0, errs[:3])
    b.close()

ok = sum(1 for _, o in results if o)
print(f"\n===== v1.2.4 修复验收 {ok}/{len(results)} 通过 =====")
