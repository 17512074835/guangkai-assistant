# -*- coding: utf-8 -*-
"""校验合并结果：课程/题数/类型分布/坏题/重复/ID唯一/旧题保留"""
import sys, io, json, collections
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
d = json.load(open('data/guangkai-backup.json', encoding='utf-8'))
old = json.load(open('data/guangkai-backup.json.bak-v123', encoding='utf-8'))
cm = {c['id']: c['name'] for c in d['courses']}
print('课程数:', len(d['courses']), '题数:', len(d['questions']))
print('ids 唯一:', len({q['id'] for q in d['questions']}) == len(d['questions']))
per = collections.Counter(q['courseId'] for q in d['questions'])
for c in d['courses']:
    qs = [q for q in d['questions'] if q['courseId'] == c['id']]
    tc = collections.Counter(q['type'] for q in qs)
    crop = [q for q in qs if q.get('source', '').startswith('PDF：')][:1]
    print(f"  {c['name']:8} {per[c['id']]:4} {dict(tc)}")
print('types all:', dict(collections.Counter(q['type'] for q in d['questions'])))
print('verification:', dict(collections.Counter(q.get('verificationStatus') for q in d['questions'])))
# 坏题
bad = [q for q in d['questions'] if q['type'] in ('single', 'multiple') and (len(q.get('options') or []) < 2 or all(len(o.strip()) <= 1 for o in q.get('options') or []))]
print('选项坏题:', len(bad), [(cm[q['courseId']], q['content'][:24], q.get('options')) for q in bad[:6]])
noans = [q for q in d['questions'] if not (q.get('correctAnswer') or '').strip()]
print('无答案题:', len(noans), [(cm[q['courseId']], q['type'], q['content'][:20]) for q in noans[:8]])
# 重复
seen = {}
dups = 0
for q in d['questions']:
    k = (q['courseId'], __import__('re').sub(r'[\s（）()．.，,。?？?！!：:；;“”"\'‘’、]', '', q['content']))
    if k in seen: dups += 1
    seen[k] = q
print('同课重复题干:', dups)
# 旧题保留
olds = {q['id'] for q in old['questions']}
news = {q['id'] for q in d['questions']}
print('旧题全部保留:', olds <= news, '| 旧题保留数:', len(olds & news), '/', len(olds))
# 检查修复的题 id 是否保留
print('合并后旧题被修改数量:', sum(1 for q in d['questions'] if q['id'] in olds and (q.get('updatedAt') != next((o['updatedAt'] for o in old['questions'] if o['id'] == q['id']), None))))
# 抽查新增题
newq = [q for q in d['questions'] if q['id'] not in olds]
print('新增题数:', len(newq), '| 其中 unverified:', sum(1 for q in newq if q.get('verificationStatus') == 'unverified'))
for q in newq[:3]:
    print('  NEW:', cm[q['courseId']], q['type'], q['content'][:40], q.get('options')[:4] if q.get('options') else '', q.get('correctAnswer'))
print('形势与政策样本:')
for q in [x for x in d['questions'] if cm[x['courseId']] == '形势与政策'][:3]:
    print('  ', q['type'], q['content'][:40], q.get('correctAnswer'), q.get('options')[:3])
