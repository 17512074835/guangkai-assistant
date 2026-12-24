# -*- coding: utf-8 -*-
"""二轮修复：把题库中「结构损坏」的旧题（选项是 A/B/C/D 占位字母或题干内联选项）用修好的解析器原地修复。
   匹配方式：剥离内联选项后的题干规范化 vs PDF 题干的规范化；命中则替换 content/options/correctAnswer/explanation/type。
   保留原 id / courseId / createdAt / updatedAt 语义（updatedAt 更新）。
"""
import sys, io, os, re, json, time, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _pdfparse as P

ROOT = r'C:\Users\14479\Documents\deepseek-harness\default-workspace\guangkai-assistant'
DATA = os.path.join(ROOT, 'data', 'guangkai-backup.json')
D = r'D:\期末练习\广东开放大学-分科目题库\广东开放大学-分科目题库'
NAME = {'人力资源管理（本专）': '人力资源'}

RE_OPT_LETTER = re.compile(r'^[A-Ha-h]$|^[A-Ha-h][.．、)）]$')

def broken(q):
    if q['type'] not in ('single', 'multiple'):
        return False
    opts = [(o or '').strip() for o in (q.get('options') or [])]
    if len(opts) < 2 or any(not o for o in opts):
        return True
    if len([o for o in opts if RE_OPT_LETTER.match(o)]) >= 2:
        return True
    if opts and all(o == opts[0] for o in opts):
        return True
    return False

INLINE_RE = re.compile(r'\s+A(?:[\.．、]\s*|\s+)(?=\S)')

def strip_inline(content):
    # 把题干中内联的 A. xx B. xx 部分删掉
    m = INLINE_RE.search(content)
    if m:
        tail = content[m.start():]
        if len(re.findall(r'(?:^|\s)[A-H](?:[\.．、]\s*|\s+)', tail)) >= 2:
            return content[:m.start()].strip()
    return content.strip()

def courseName(f):
    b = os.path.basename(f)[:-4]
    return NAME.get(b, b.replace('（本专）', '').replace('（专）', ''))

def main(apply=False):
    d = json.load(open(DATA, encoding='utf-8'))
    now = int(time.time() * 1000)
    cmap = {c['name']: c for c in d['courses']}
    byCourse = collections.defaultdict(list)
    for q in d['questions']:
        byCourse[q['courseId']].append(q)
    stat = collections.Counter()
    misses = []
    for f in sorted(x for x in os.listdir(D) if x.endswith('.pdf')):
        name = courseName(f)
        c = cmap.get(name)
        if not c: continue
        qs, bad = P.to_questions(os.path.join(D, f))
        # 建索引：PDF 题 norm(stem) → q
        pdf_map = {}
        for q in qs:
            pdf_map.setdefault(P.norm(q['content']), q)
        for e in byCourse[c['id']]:
            if not broken(e): continue
            stat['broken_total'] += 1
            key1 = P.norm(strip_inline(e['content']))
            q = pdf_map.get(key1)
            if q is None:
                # 再试：完整题干
                q = pdf_map.get(P.norm(e['content']))
            if q is None:
                misses.append((name, e['content'][:40], e.get('options'), e.get('correctAnswer')))
                stat['miss'] += 1
                continue
            # 命中 → 原地修复
            e['content'] = q['content']; e['options'] = q['options']; e['correctAnswer'] = q['correctAnswer']
            e['type'] = q['type']
            if q.get('explanation'): e['explanation'] = q['explanation']
            e['verificationStatus'] = q['verificationStatus']
            e['updatedAt'] = now
            e.pop('qualityStatus', None)
            stat['repaired'] += 1
    print('PLAN' if not apply else 'APPLIED', dict(stat))
    for m in misses[:12]: print('  MISS:', m[0], '|', m[1], '|', m[2], '|', m[3])
    if apply and stat['repaired'] > 0:
        json.dump(d, open(DATA, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print('WROTE', DATA, os.path.getsize(DATA))
    # 修复后剩余 broken
    rem = [q for q in d['questions'] if broken(q)]
    print('remaining broken:', len(rem), collections.Counter(cmap['name'] if False else next((c['name'] for c in d['courses'] if c['id'] == q['courseId']), '?') for q in rem))

if __name__ == '__main__':
    main(apply='--apply' in sys.argv)
