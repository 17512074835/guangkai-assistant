# -*- coding: utf-8 -*-
"""合并 PDF 到内置题库（data/guangkai-backup.json）：
   策略（不删除、不覆盖已有学习数据；只改题目内容字段）：
   1) 新增：PDF 中有、题库中没有的题目 → 追加（新题 id 用 uuid，courseId 归到对应课程；形势与政策 → 新建第 10 门课程）
   2) 修复：题库已有但「选项只有字母/无答案」的坏题 → 用 PDF 的正确选项 + 答案 + 解析补全（保留原 id、createdAt）
   3) 补齐：同题同类型但答案为空 → 用 PDF 的答案补上（保留原 id）
   4) 冲突：已有题与 PDF 在「正确答案文本」或题型上不一致 → 不自动改，记录到 data/pdf-conflicts.json 供人工核对
   5) PDF 缺失答案的题（如市场营销 143-149、电子商务部分简答）→ 新增为 unverified，不编造
   6) 同名题（题干规范化后相同）只保留一条
"""
import sys, io, os, re, json, uuid, time, collections, shutil
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _pdfparse as P

ROOT = r'C:\Users\14479\Documents\deepseek-harness\default-workspace\guangkai-assistant'
DATA = os.path.join(ROOT, 'data', 'guangkai-backup.json')
D = r'D:\期末练习\广东开放大学-分科目题库\广东开放大学-分科目题库'
NAME = {'人力资源管理（本专）': '人力资源'}
def courseName(f):
    b = os.path.basename(f)[:-4]
    return NAME.get(b, b.replace('（本专）', '').replace('（专）', ''))

def new_qid():
    return 'q_' + uuid.uuid4().hex[:8] + '-' + uuid.uuid4().hex[:4] + '-' + uuid.uuid4().hex[:4] + '-' + uuid.uuid4().hex[:4] + '-' + uuid.uuid4().hex[:12]

def ans_text(q):
    if q['type'] == 'judge': return q['correctAnswer']
    if q['type'] == 'short': return P.norm(q['correctAnswer'])
    opts = q.get('options') or []
    a = q.get('correctAnswer') or ''
    if not a or not opts: return ''
    try: return P.clean_opt(opts[ord(a[0]) - 65])
    except Exception: return ''

def is_broken(q):
    opts = q.get('options') or []
    return (not (q.get('correctAnswer') or '').strip()) or (q['type'] in ('single', 'multiple') and (len(opts) < 2 or all(len(o.strip()) <= 1 for o in opts)))

def main(apply=False):
    d = json.load(open(DATA, encoding='utf-8'))
    now = int(time.time() * 1000)
    cmap = {c['name']: c for c in d['courses']}
    # 按课程建 (norm stem → 题目) 索引
    byCourse = collections.defaultdict(dict)
    for q in d['questions']:
        byCourse[q['courseId']][P.norm(q['content'])] = q

    stats = collections.Counter()
    conflicts = []
    per_course = []
    src_map = {}

    pdf_files = sorted(f for f in os.listdir(D) if f.endswith('.pdf'))
    for f in pdf_files:
        name = courseName(f)
        qs, bad = P.to_questions(os.path.join(D, f))
        course = cmap.get(name)
        if course is None:
            cid = 'course_' + uuid.uuid4().hex[:8] + '-' + uuid.uuid4().hex[:4] + '-' + uuid.uuid4().hex[:4] + '-' + uuid.uuid4().hex[:4] + '-' + uuid.uuid4().hex[:12]
            course = {'id': cid, 'name': name, 'description': f'{name} 网课题库（来源：{f}）', 'createdAt': now, 'updatedAt': now}
            d['courses'].append(course); cmap[name] = course
            stats['new_courses'] += 1
        cid = course['id']
        ex = byCourse[cid]
        added = repaired = filled = same = 0
        for q in qs:
            k = P.norm(q['content'])
            e = ex.get(k)
            if e is None:
                nq = {
                    'id': new_qid(), 'courseId': cid, 'type': q['type'], 'content': q['content'],
                    'options': q['options'], 'correctAnswer': q['correctAnswer'], 'explanation': q.get('explanation', ''),
                    'source': q['source'], 'verificationStatus': q['verificationStatus'],
                    'createdAt': now, 'updatedAt': now,
                }
                d['questions'].append(nq); ex[k] = nq; added += 1; continue
            # 同名题已存在
            if is_broken(e) and q['type'] in ('single', 'multiple', 'judge') and not is_broken(q):
                # 修复：补选项/答案/解析（保留 id、createdAt、历史）
                e['type'] = q['type'] if q['type'] != 'multiple' or e['type'] == 'single' else e['type']
                # 若 PDF 多选而原单选：改成 multiple（答案多字母）
                e['type'] = q['type']
                e['options'] = q['options']; e['correctAnswer'] = q['correctAnswer']
                if q.get('explanation'): e['explanation'] = q['explanation']
                e['verificationStatus'] = q['verificationStatus']; e['updatedAt'] = now
                e.setdefault('qualityStatus', 'normal'); e.pop('qualityStatus', None)
                repaired += 1; continue
            if e['type'] != q['type']:
                # 题型冲突（原单选 vs PDF 多选）：若两侧选项文本完全一致 → 以 PDF 题型/答案为准修正（旧批量导入把多选标成了单选）
                eo = [P.clean_opt(o) for o in (e.get('options') or [])]
                qo = [P.clean_opt(o) for o in (q.get('options') or [])]
                if q['type'] == 'multiple' and e['type'] == 'single' and eo == qo and len(qo) >= 2:
                    e['type'] = 'multiple'; e['correctAnswer'] = q['correctAnswer']; e['verificationStatus'] = q['verificationStatus']
                    if q.get('explanation'): e['explanation'] = q['explanation']
                    e['updatedAt'] = now
                    repaired += 1; continue
                et = ans_text(e); nt = ans_text(q)
                conflicts.append({'course': name, 'kind': 'type', 'questionId': e['id'], 'content': e['content'][:80],
                                  'existingType': e['type'], 'existingAnswer': et[:60], 'pdfType': q['type'], 'pdfAnswer': nt[:60],
                                  'existingOptions': e.get('options'), 'pdfOptions': q.get('options')})
                stats['type_conflict'] += 1; continue
            if q['type'] in ('single', 'multiple'):
                et, nt = ans_text(e), ans_text(q)
                if not (e.get('correctAnswer') or '').strip():
                    e['correctAnswer'] = q['correctAnswer']; e['verificationStatus'] = q['verificationStatus']; e['updatedAt'] = now; filled += 1; continue
                # PDF 里该题答案缺失（如市场营销 143-149、营销 20）：保留现有答案，不算冲突
                if not nt:
                    same += 1; stats['pdf_missing_keep_existing'] += 1; continue
                if et == nt:
                    same += 1; continue
                # 选项文本不一致（不同来源的选项表述不同）：只记录冲突，绝不自动改现有答案
                conflicts.append({'course': name, 'kind': 'answer', 'questionId': e['id'], 'content': e['content'][:80],
                                  'existingAnswer': (e.get('correctAnswer') or '') + ' ' + et[:40], 'pdfAnswer': q['correctAnswer'] + ' ' + nt[:40],
                                  'existingOptions': [o[:40] for o in (e.get('options') or [])], 'pdfOptions': [o[:40] for o in (q.get('options') or [])]})
                stats['answer_conflict'] += 1; continue
            if q['type'] == 'judge':
                if e.get('correctAnswer') == q['correctAnswer']: same += 1; continue
                conflicts.append({'course': name, 'kind': 'answer', 'questionId': e['id'], 'content': e['content'][:80], 'existingAnswer': e.get('correctAnswer'), 'pdfAnswer': q['correctAnswer']})
                stats['answer_conflict'] += 1; continue
            same += 1
        stats['added'] += added; stats['repaired'] += repaired; stats['filled'] += filled; stats['same'] += same
        per_course.append((name, len(ex), added, repaired, filled, len(bad)))
    stats['total_questions'] = len(d['questions']); stats['total_courses'] = len(d['courses'])
    stats['pdf_parsed'] = sum(x[1] for x in per_course) + 0
    print('PLAN' if not apply else 'APPLIED')
    for x in per_course: print(f'  {x[0]:12} 原{x[1]:4} 新增{x[2]:4} 修复{x[3]:3} 补答案{x[4]:3} PDF坏{x[5]:2}')
    print('STATS', dict(stats))
    print('conflicts:', len(conflicts), collections.Counter(c['kind'] for c in conflicts))
    return d, conflicts, stats

if __name__ == '__main__':
    apply = '--apply' in sys.argv
    d, conflicts, stats = main(apply=False)
    if apply:
        # 重新执行真正写入
        if not os.path.exists(DATA + '.bak-v123'):
            shutil.copy2(DATA, DATA + '.bak-v123')
        d, conflicts, stats = main(apply=True)
        json.dump(d, open(DATA, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        json.dump({'generatedAt': int(time.time() * 1000), 'conflicts': conflicts, 'stats': dict(stats)}, open(os.path.join(ROOT, 'data', 'pdf-conflicts.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print('WROTE', DATA, os.path.getsize(DATA))
