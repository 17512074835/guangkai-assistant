# -*- coding: utf-8 -*-
"""构造测试 PDF：先按真实题库 PDF 的样式写 HTML，再请 Edge 的 headless print-to-pdf 打印成 PDF。"""
import html, os, subprocess, sys

OUT = sys.argv[1] if len(sys.argv) > 1 else r'C:\Users\14479\Documents\deepseek-harness\default-workspace\guangkai-assistant\testdata'
os.makedirs(OUT, exist_ok=True)
EDGE = r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'

questions = []
# 30 单选（10 道带答案的样式一，10 道带答案的样式二，10 道无答案）
letters = ['A', 'B', 'C', 'D']
for i in range(1, 31):
    ans = letters[i % 4]
    if i % 3 == 1:
        questions.append({
            'stem': f'单选测试题 {i}：下列哪一项属于抽样调查的特点？（ ）',
            'options': [f'选项甲 {i} 描述', f'选项乙 {i} 描述', f'选项丙 {i} 描述', f'选项丁 {i} 描述'],
            'ans': ans,
            'exp': f'这是第 {i} 题的答案解析：抽样调查需要遵循随机原则。',
        })
    elif i % 3 == 2:
        questions.append({
            'stem': f'单选测试题 {i}：关于市场调查，以下说法正确的是（）。',
            'options': [f'内容一 {i}', f'内容二 {i}', f'内容三 {i}', f'内容四 {i}'],
            'ans': ans,
            'exp': f'解析 {i}：按教材定义理解。',
        })
    else:
        questions.append({
            'stem': f'单选测试题 {i}：这是一道没有给出答案的题目，用来测试答案待核实。',
            'options': [f'甲 {i}', f'乙 {i}', f'丙 {i}', f'丁 {i}'],
            'ans': None,
            'exp': None,
        })

# 15 判断（10 有答案，5 无答案）
for i in range(1, 16):
    ans = '对' if i % 2 else '错'
    questions.append({
        'stem': f'判断测试题 {i}：市场调查必须遵循客观性原则，结果应真实反映市场情况。',
        'options': [],
        'ans': ans if i <= 10 else None,
        'exp': f'判断解析 {i}。' if i <= 10 else None,
    })

rows = []
rows.append('<h1>市场调查与预测测试题库</h1>')
rows.append('<h2>第一部分 单项选择题（共30题）</h2>')
for idx, q in enumerate(questions[:30], 1):
    rows.append(f'<p class="q">{idx}. {html.escape(q["stem"])}</p>')
    for k, o in enumerate(q['options']):
        rows.append(f'<p class="o">{letters[k]}. {html.escape(o)}</p>')
    if q['ans']:
        rows.append(f'<p class="a">正确答案：{q["ans"]}</p>')
    if q['exp']:
        rows.append(f'<p class="e">解析：{html.escape(q["exp"])}</p>')

rows.append('<h2>第二部分 判断题（共15题）</h2>')
start = len(rows)
for idx, q in enumerate(questions[30:], 1):
    rows.append(f'<p class="q">{idx}. {html.escape(q["stem"])}</p>')
    if q['ans']:
        rows.append(f'<p class="a">正确答案：{"√（对）" if q["ans"] == "对" else "×（错）"}</p>')
    if q['exp']:
        rows.append(f'<p class="e">{html.escape(q["exp"])}</p>')

doc = f"""<!doctype html><html><head><meta charset="utf-8"><style>
body{{font-family:"Microsoft YaHei",SimSun,sans-serif;font-size:11pt;line-height:1.5;margin:14mm}}
h1{{font-size:16pt;text-align:center}} h2{{font-size:13pt;margin:14pt 0 6pt}}
p{{margin:2pt 0}} .q{{font-weight:bold}} .a{{color:#b3261e;font-weight:bold}} .e{{color:#444;font-size:10pt}}
</style></head><body>{''.join(rows)}</body></html>"""
html_path = os.path.join(OUT, 'sample-quiz.html')
pdf_path = os.path.join(OUT, '市场调查与预测-测试题库.pdf')
open(html_path, 'w', encoding='utf-8').write(doc)
prof = os.path.join(os.environ['TEMP'], 'edge-pdf-quiztest')
args = [EDGE, '--headless=new', '--disable-gpu', '--no-first-run', f'--user-data-dir={prof}',
        f'--print-to-pdf={pdf_path}', '--no-pdf-header-footer', 'file:///' + html_path.replace('\\', '/')]
subprocess.run(args, check=False, timeout=90)
print('pdf exists:', os.path.exists(pdf_path), os.path.getsize(pdf_path) if os.path.exists(pdf_path) else 0)
