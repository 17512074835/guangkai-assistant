# -*- coding: utf-8 -*-
"""导入 E:/zcbks/工商企业管理题库.xlsx 到 data/guangkai-backup.json（v1.5.0 用脚本，一次性执行）。
用法: python testdata/_zcbks_import.py [xlsx]
规则：去重、答案冲突跳过、题干清洗、判断题归一、新增 3 门课与缺的题；已存在题目不动。
"""
﻿import openpyxl, io, sys, json, re, uuid, time
from collections import Counter, defaultdict
sys.stdout=io.TextIOWrapper(sys.stdout.buffer,encoding='utf-8')
XLSX=sys.argv[1] if len(sys.argv)>1 else r'E:\zcbks\工商企业管理题库.xlsx'
DATA='data/guangkai-backup.json'

def norm(s): return re.sub(r'[\s（）()．.，,。?？?！!：:；;“”"\'‘’、]', '', str(s or '')).lower()
def clean(s): return re.sub(r'[\uf00c\uf00d]', '', str(s or '')).strip()
DATE=re.compile(r'^\d?(\d{4}年\d{1,2}月\d{1,2}日)\s*(\d{1,2}:\d{2})\s*(保存：|保存：对答案已保存|保存：错答案已保存|答题结束)?\s*(对|错)?(答案已保存)?(正确|错误)?(\d+\.\d+)?\s*')
def strip_noise(s):
    s=str(s).strip()
    m=DATE.match(s)
    if m: s=s[m.end():].strip()
    s=re.sub(r'^\d{1,5}\s*[、.．]\s*', '', s)
    s=re.sub(r'（\s*\d+\s*分\s*）\s*答案\s*[:：]\s*[A-Za-z]+\s*$', '', s).strip()
    s=s.replace('彩蛋','（ ）')
    return s
def opts(r):
    o=[clean(r[i]) if r[i] is not None else '' for i in range(4,9)]
    while o and not o[-1]: o.pop()
    return o
def qtype(r):
    o=opts(r)
    if o in (['对','错'], ['正确','错误']): return 'judge'
    return 'multiple' if str(r[2]).strip()=='多选题' else 'single'
def answer(r):
    o=opts(r); a=clean(r[9]).upper(); ty=qtype(r)
    if ty=='judge': return '对' if a=='A' else ('错' if a=='B' else a)
    return a
def atext(r):
    o=opts(r); a=answer(r); ty=qtype(r)
    if ty=='judge': return a
    return '|'.join(sorted({o[ord(c)-65].strip() for c in a if 0<=ord(c)-65<len(o)}))
def bad(r):
    o=opts(r); a=answer(r); ty=qtype(r)
    if not o: return 'noopt'
    if any(not x for x in o): return 'emptyopt'
    if len(o)!=len(set(o)): return 'dupopt'
    if ty=='judge': return '' if a in ('对','错') else 'judgeN'
    if any(ord(c)-65>=len(o) or ord(c)-65<0 for c in a): return 'ansrange'
    if ty=='single' and len(a)!=1: return 'singleN'
    if ty=='multiple' and len(a)<2: return 'multiN'
    return ''
def atext_o(q):
    if q['type']=='judge': return q['correctAnswer']
    o=q.get('options') or []; a=q.get('correctAnswer') or ''
    return '|'.join(sorted({o[ord(c)-65].strip() for c in a if 0<=ord(c)-65<len(o)}))

d=json.loads(open(DATA,'rb').read().decode('utf-8'))
cm={c['id']:c['name'] for c in d['courses']}
old={}
for q in d['questions']: old.setdefault(cm[q['courseId']],{})[norm(q['content'])]=q
wb=openpyxl.load_workbook(XLSX, read_only=True, data_only=True)
rows=list(wb['全部题目'].iter_rows(values_only=True))[1:]
NAME={'人力资源管理':'人力资源'}
G=defaultdict(list)
for i,r in enumerate(rows,2):
    G[(str(r[1]).strip(), norm(strip_noise(r[3])))].append((i,r))

now=int(time.time()*1000)
newcourses={}
for c in ['供应链管理','现代企业管理','生产与运作管理']:
    cid='course_'+str(uuid.uuid4())
    newcourses[c]=cid
    d['courses'].append({'id':cid,'name':c,'description':f'{c} 工商企业管理题库（来源：E:/zcbks/工商企业管理题库.xlsx）','createdAt':now,'updatedAt':now})

name2id={c['name']:c['id'] for c in d['courses']}
newrows=[]; skip=Counter(); conflicts=[]
for (c,stem),items in G.items():
    oc=NAME.get(c,c); oldc=old.get(oc,{})
    valid=[(i,r) for i,r in items if not bad(r)]
    if not valid:
        skip['allbad']+=1; conflicts.append({'kind':'allbad','course':c,'content':strip_noise(items[0][1][3])[:90],'issues':[bad(r) for i,r in items]}); continue
    c2=Counter(atext(r) for i,r in valid); top=c2.most_common()
    if len(top)>1 and top[0][1]==top[1][1]:
        skip['tie']+=1; conflicts.append({'kind':'tie','course':c,'content':strip_noise(valid[0][1][3])[:90],'answers':[(i,atext(r)[:80]) for i,r in valid]}); continue
    pick=top[0][0]
    rep=next((i,r) for i,r in valid if atext(r)==pick)
    if stem in oldc:
        if atext_o(oldc[stem])!=pick:
            skip['old-conflict']+=1; conflicts.append({'kind':'old-conflict','course':c,'content':strip_noise(rep[1][3])[:90],'xlsxAnswer':pick[:80],'oldAnswer':atext_o(oldc[stem])[:80]})
        else: skip['dup-old']+=1
        continue
    newrows.append((c,rep[0],rep[1],pick))

added=[]
for k,(c,i,r,pick) in enumerate(newrows):
    ty=qtype(r)
    cid=name2id[oc] if False else name2id[NAME.get(c,c)]
    q={'id':'q_'+str(uuid.uuid4()),'courseId':cid,'type':ty,'content':strip_noise(r[3]),
       'options': [] if ty=='judge' else opts(r),
       'correctAnswer': '对' if ty=='judge' and answer(r)=='对' else ('错' if ty=='judge' else answer(r)),
       'explanation':'', 'source':'Excel：工商企业管理题库.xlsx（E:/zcbks）','verificationStatus':'source-answer',
       'createdAt':now+k,'updatedAt':now+k}
    added.append(q)
d['questions'].extend(added)
d['exportedAt']=now
out=json.dumps(d,ensure_ascii=False,indent=1)
out=out.replace('\n','\r\n') if b'\r\n' in open(DATA,'rb').read() else out
open(DATA,'w',encoding='utf-8',newline='').write(out)
json.dump({'generatedAt':now,'source':'E:/zcbks/工商企业管理题库.xlsx','stats':dict(skip),'conflicts':conflicts}, open('data/zcbks-conflicts.json','w',encoding='utf-8'), ensure_ascii=False, indent=1)
print('added', len(added), 'total questions', len(d['questions']), 'courses', len(d['courses']))
print('skip', dict(skip))
print('per course:')
for c in ['供应链管理','现代企业管理','生产与运作管理','财务管理','客户服务管理','人力资源']:
    print('  ', c, sum(1 for q in added if q['courseId']==name2id[c]))
print('types:', Counter(q['type'] for q in added))
