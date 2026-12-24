# -*- coding: utf-8 -*-
"""通用国开题库 PDF 解析器（v1.2.3）：选择题 / 判断题 / 简答题
   改进点：
   - 同一行多个选项（A. xx B. yy C. zz D. ww）自动拆开
   - 答案没有字母前缀时按选项文本匹配；多字母答案（A,C）→ multiple
   - 空答案（PDF 缺失）保留为 unverified，不编造
   - 题号必须递增（避免把解析里的编号误判成新题）
   - 页眉/页脚/页码/说明行过滤
"""
import re, os
import fitz

HEAD_RE = re.compile(r'^(\d{1,3})\.\s*(.*)$')
OPT_START_RE = re.compile(r'^([A-H])[\.．、]\s*(.*)$')
ANS_RE = re.compile(r'^正确答案[：:]\s*(.*)$')
EXP_RE = re.compile(r'^(?:解析|【答案解析】)[：:]?\s*(.*)$')
REF_RE = re.compile(r'^参考答案[：:]\s*(.*)$')
SECTION_RE = re.compile(r'^[一二三四五六七八九十]+、\s*(选择题|判断题|简答题)（(\d+)\s*题）\s*$')

def norm(s: str) -> str:
    return re.sub(r'[\s（）()．.，,。?？?！!：:；;“”"\'‘’、]', '', s or '')

def clean_opt(s: str) -> str:
    return re.sub(r'[\s。．.，,；;：:]', '', s or '')

def _split_inline_options(text: str):
    """把一行里的多个选项拆开。返回 [(letter, text), ...]"""
    # 找到所有 “字母. ” 的位置
    ms = list(re.finditer(r'(?:^|\s)([A-H])[\.．、]\s*', text))
    out = []
    for i, m in enumerate(ms):
        letter = m.group(1)
        start = m.end()
        end = ms[i + 1].start() if i + 1 < len(ms) else len(text)
        out.append((letter, text[start:end].strip()))
    return out

def _extract_lines(doc, pdf_path):
    title = os.path.basename(pdf_path).replace('.pdf', '')
    lines = []
    for i in range(doc.page_count):
        raw = doc[i].get_text().replace('\x00', '\n')
        ptxt = raw.split('\n')
        for j, l in enumerate(ptxt):
            s = l.strip()
            if not s: continue
            if re.fullmatch(r'\d{1,3}', s): continue
            if s == title: continue
            if s in ('网课题库 · 题干 · 选项 · 答案 · 解析',): continue
            if s.startswith('来源：course.ougd.cn'): continue
            if s.startswith('共 ') and '题（' in s and '）' in s: continue
            # 每页第一行若是「XX（本专）」形式的课程标题
            if j == 0 and re.fullmatch(r'[^\s（）]{2,12}（[^）]{1,4}）', s): continue
            lines.append(s)
    return lines

def _logical(lines):
    """把 PDF 折行拼回逻辑行；新逻辑行：题号 / 选项 / 正确答案 / 解析 / 参考答案 / 分节标题"""
    out = []
    for s in lines:
        if HEAD_RE.match(s) or OPT_START_RE.match(s) or ANS_RE.match(s) or EXP_RE.match(s) or REF_RE.match(s) or SECTION_RE.match(s):
            out.append(s)
        elif out:
            out[-1] += s
        else:
            out.append(s)
    return out

_INLINE_START_RE = re.compile(r'(?:^|\s)([A-H])[\.．、]?\s+[^\s]')

def _split_inline(lines):
    # 把「题干 A 选项1 B 选项2 C 选项3 D 选项4」或「题干 A．选项1 B．选项2 …」拆成 [题干, A. …, B. …]
    out = []
    OPT_MARK = re.compile(r'(?:^|\s)([A-H])(?:[\.．、]\s*|\s+)')
    for s in lines:
        if HEAD_RE.match(s) and not ANS_RE.match(s) and not EXP_RE.match(s) and not OPT_START_RE.match(s):
            m = HEAD_RE.match(s)
            stem = m.group(2)
            best = None
            for am in re.finditer(r'(?:^|\s)\s*A(?:[\.．、]\s*|\s+)(?=\S)', stem):
                rest = stem[am.start():]
                ms = list(OPT_MARK.finditer(rest))
                if len(ms) >= 3 and ms[0].group(1) == 'A':
                    seq = [x.group(1) for x in ms]
                    ok = all(seq[i] == chr(ord('A') + i) for i in range(min(len(seq), 6)))
                    if ok and len(seq) <= 6:
                        best = (am.start(), rest, ms)
                        break
            if best:
                st, rest, ms = best
                new_lines = [f'{m.group(1)}. ' + stem[:st].strip()]
                for i, mm in enumerate(ms):
                    a = mm.end()
                    b = ms[i + 1].start() if i + 1 < len(ms) else len(rest)
                    txt = rest[a:b].strip()
                    if txt:
                        new_lines.append(f'{mm.group(1)}. {txt}')
                if len(new_lines) >= 4:
                    out.extend(new_lines)
                    continue
        out.append(s)
    return out

def parse_pdf(path):
    """返回 (sections, items) —— items: [{kind,no,stem,options[(letter,text)],ans_raw,exp,ref_raw}]"""
    doc = fitz.open(path)
    lines = _logical(_split_inline(_logical(_extract_lines(doc, path))))
    # 分节
    sec = None
    sections = []
    for s in lines:
        m = SECTION_RE.match(s)
        if m:
            sec = {'type': m.group(1), 'count': int(m.group(2))}
            sections.append({'type': m.group(1), 'count': int(m.group(2)), 'items': []})
            continue
        if sections: sections[-1]['items'].append(s)

    out_sections = []
    for sv in sections:
        kind = {'选择题': 'choice', '判断题': 'judge', '简答题': 'short'}[sv['type']]
        qs = []
        cur = None; mode = None; last_no = 0
        for s in sv['items']:
            m = HEAD_RE.match(s)
            if m:
                no = int(m.group(1))
                # 题号必须递增（否则当成续行）
                if no == last_no + 1 or (last_no == 0 and no >= 1):
                    if cur is not None: qs.append(cur)
                    cur = {'kind': kind, 'no': no, 'stem': m.group(2).strip(), 'options': [], 'ans_raw': None, 'exp': '', 'ref_raw': None}
                    mode = 'stem'; last_no = no; continue
            if cur is None: continue
            a = ANS_RE.match(s)
            if a: cur['ans_raw'] = a.group(1).strip(); mode = 'ans'; continue
            r = REF_RE.match(s)
            if r: cur['ref_raw'] = r.group(1).strip(); mode = 'ref'; continue
            e = EXP_RE.match(s)
            if e: cur['exp'] = (e.group(1) or '').strip(); mode = 'exp'; continue
            if kind == 'choice' and OPT_START_RE.match(s):
                opts = _split_inline_options(s)
                cur['options'].extend([(a2, b2) for a2, b2 in opts])
                mode = 'opt'; continue
            # 续行
            if mode == 'stem': cur['stem'] += s
            elif mode == 'opt' and cur['options']: cur['options'][-1] = (cur['options'][-1][0], cur['options'][-1][1] + s)
            elif mode == 'ans' and cur['ans_raw'] is not None: cur['ans_raw'] += s
            elif mode == 'ref' and cur['ref_raw'] is not None: cur['ref_raw'] += s
            elif mode == 'exp': cur['exp'] += s
        if cur is not None: qs.append(cur)
        if kind == 'choice':
            for q in qs:
                _fix_inline_stem_options(q)
        # 同一节内题号重复（PDF 中重复出现）→ 只保留首次出现的题号
        seen_no = set(); dedup = []
        for q in qs:
            if q['no'] in seen_no: continue
            seen_no.add(q['no']); dedup.append(q)
        out_sections.append({'type': kind, 'count': sv['count'], 'items': dedup})
    return out_sections

def _fix_inline_stem_options(q):
    opts = q.get('options') or []
    letters = ['A', 'B', 'C', 'D', 'E', 'F']
    placeholder = (not opts) or all(len(t.strip()) <= 1 for _, t in opts)
    if not placeholder:
        return
    stem = q['stem']
    ms_all = list(re.finditer(r'(?:^|\s)([A-H])[\.．、]?\s*[^\s]', stem))
    start = None; ms = None
    for mm in ms_all:
        if mm.group(1) != 'A':
            continue
        rest = stem[mm.start():]
        ms2 = list(re.finditer(r'(?:^|\s)([A-H])(?:[\.．、]\s*|\s+)', rest))
        if len(ms2) >= 3 and [x.group(1) for x in ms2] == letters[:len(ms2)]:
            start = mm.start(); ms = ms2; break
    if start is None or ms is None:
        return
    rest_full = stem[start:]
    new_opts = []
    for idx, mm in enumerate(ms):
        s = start + mm.end()
        e = start + (ms[idx + 1].start() if idx + 1 < len(ms) else len(rest_full))
        new_opts.append((mm.group(1), stem[s:e].strip()))
    if len(new_opts) >= 2 and all(len(tt.strip()) > 0 for _, tt in new_opts):
        q['stem'] = stem[:start].strip()
        q['options'] = new_opts


def to_questions(path, source_tag=None):
    """把 PDF 转成统一题目结构 + 解析错误列表"""
    secs = parse_pdf(path)
    src = source_tag or ('PDF：' + os.path.basename(path))
    items = [x for s in secs for x in s['items']]
    qs = []; bad = []
    for q in items:
        stem = re.sub(r'\s+', ' ', q['stem']).strip()
        if not stem:
            bad.append((q['kind'], q['no'], 'empty stem')); continue
        if q['kind'] == 'judge':
            raw = (q.get('ans_raw') or '').strip()
            a = re.sub(r'[\s“”"\'。.]', '', raw)
            if a in ('对', '错'):
                qs.append({'type': 'judge', 'content': stem, 'options': [], 'correctAnswer': a, 'explanation': re.sub(r'\s+', ' ', q['exp']).strip()[:4000], 'verificationStatus': 'source-answer', 'source': src})
            else:
                qs.append({'type': 'judge', 'content': stem, 'options': [], 'correctAnswer': '', 'explanation': '', 'verificationStatus': 'unverified', 'source': src})
                bad.append(('judge', q['no'], 'ans missing/invalid: ' + raw[:20]))
            continue
        if q['kind'] == 'short':
            ans = (q.get('ref_raw') or '').strip()
            if not ans or '未记录' in ans or ans in ('无', '暂无'):
                qs.append({'type': 'short', 'content': stem, 'options': [], 'correctAnswer': '', 'explanation': '', 'verificationStatus': 'unverified', 'source': src})
                bad.append(('short', q['no'], 'no reference answer'))
            else:
                qs.append({'type': 'short', 'content': stem, 'options': [], 'correctAnswer': ans[:2000], 'explanation': '', 'verificationStatus': 'source-answer', 'source': src})
            continue
        # choice
        opts = [(l, re.sub(r'\s+', ' ', t).strip()) for l, t in q['options'] if t.strip()]
        letters = [l for l, _ in opts]
        raw = (q.get('ans_raw') or '').strip()
        if not opts:
            bad.append(('choice', q['no'], 'no options')); continue
        # 多选（A,C. 文案 A文案, B文案）
        ml = re.match(r'^([A-H])\s*[,，、]\s*([A-H])(?:\s*[,，、]\s*([A-H]))?(?:\s*[,，、]\s*([A-H]))?[\.．、]?', raw)
        if ml:
            picked = [x for x in ml.groups() if x]
            ok = all(p in letters for p in picked)
            if ok:
                qs.append({'type': 'multiple', 'content': stem, 'options': [t for _, t in opts], 'correctAnswer': ''.join(sorted(picked)), 'explanation': re.sub(r'\s+', ' ', q['exp']).strip()[:4000], 'verificationStatus': 'source-answer', 'source': src})
                continue
        m = re.match(r'^([A-H])[\.．、]?\s*(.*)$', raw)
        ans_letter = None
        if m:
            letter, txt = m.group(1), m.group(2).strip()
            if letter in letters:
                # 占位答案（如「C. C」「C」只给字母）→ 直接按字母采信
                if txt == letter or txt == '':
                    ans_letter = letter
                else:
                    a = norm(txt); b = norm(dict(opts)[letter])
                    if a == b or (len(a) >= 6 and (a in b or b in a)) or (len(b) >= 6 and (a in b or b in a)):
                        ans_letter = letter
        if ans_letter is None and raw:
            # 无字母前缀：按文本匹配选项
            for l, t in opts:
                if norm(raw) and norm(raw) == norm(t):
                    ans_letter = l; break
        if ans_letter is None:
            qs.append({'type': 'single', 'content': stem, 'options': [t for _, t in opts], 'correctAnswer': '', 'explanation': re.sub(r'\s+', ' ', q['exp']).strip()[:4000], 'verificationStatus': 'unverified', 'source': src})
            bad.append(('choice', q['no'], 'answer not matched: ' + raw[:24]))
            continue
        qs.append({'type': 'single', 'content': stem, 'options': [t for _, t in opts], 'correctAnswer': ans_letter, 'explanation': re.sub(r'\s+', ' ', q['exp']).strip()[:4000], 'verificationStatus': 'source-answer', 'source': src})
    return qs, bad

if __name__ == '__main__':
    import sys, io, collections
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
    D = r'D:\期末练习\广东开放大学-分科目题库\广东开放大学-分科目题库'
    for f in sorted(os.listdir(D)):
        if not f.endswith('.pdf'): continue
        doc = fitz.open(os.path.join(D, f))
        head = doc[0].get_text().split('\n')[:5]
        qs, bad = to_questions(os.path.join(D, f))
        print(f'{f:28} | parsed {len(qs):4} | bad {len(bad):2} | types {dict(collections.Counter(q["type"] for q in qs))} | unverified {sum(1 for q in qs if q["verificationStatus"]=="unverified"):2}')
