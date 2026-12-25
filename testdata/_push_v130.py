# -*- coding: utf-8 -*-
"""v1.3.0 推送：用 GitHub Git Data API 一次提交把本地工作区全部变更推到 main（不依赖 git push 的 TLS）。"""
import base64, os, subprocess, sys, io, time, json
import requests
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

REPO = '17512074835/guangkai-assistant'
PROJ = r'C:\Users\14479\Documents\deepseek-harness\default-workspace\guangkai-assistant'
PROXY = {'http': 'http://127.0.0.1:7897', 'https': 'http://127.0.0.1:7897'}
p = subprocess.run(['git', 'credential', 'fill'], input='protocol=https\nhost=github.com\n\n', capture_output=True, text=True, cwd=PROJ)
tok = next((l.split('=', 1)[1].strip() for l in p.stdout.splitlines() if l.startswith('password=')), '')
if not tok:
    raise SystemExit('no github token')
S = requests.Session(); S.proxies = PROXY
S.headers.update({'Authorization': f'token {tok}', 'User-Agent': 'gk-deploy', 'Accept': 'application/vnd.github+json'})
API = f'https://api.github.com/repos/{REPO}'

def gh(method, path, **kw):
    r = S.request(method, f'{API}{path}', timeout=120, **kw)
    return r

# 1) 本地提交（保证工作区记录一致）
msg = 'feat: v1.3.0 iOS 个人安装版（Capacitor 6 外壳、原生适配、macOS 构建工作流）'
st = subprocess.run(['git', 'status', '--porcelain'], capture_output=True, text=True, cwd=PROJ).stdout.strip()
if st:
    subprocess.run(['git', '-c', 'user.name=guangkai-agent', '-c', 'user.email=guangkai-agent@users.noreply.github.com', 'add', '-A'], cwd=PROJ, check=True)
    subprocess.run(['git', '-c', 'user.name=guangkai-agent', '-c', 'user.email=guangkai-agent@users.noreply.github.com', 'commit', '-m', msg], cwd=PROJ, check=False)
local_head = subprocess.run(['git', 'rev-parse', 'HEAD'], capture_output=True, text=True, cwd=PROJ).stdout.strip()
local_head = subprocess.run(['git', 'rev-parse', 'HEAD'], capture_output=True, text=True, cwd=PROJ).stdout.strip()
print('local head', local_head[:10])

# 2) 收集「本地 HEAD 相对远程 main 变更的路径」
ref = gh('GET', '/git/refs/heads/main').json()
remote_head = ref['object']['sha']
print('remote head', remote_head[:10])
if remote_head == local_head:
    print('already in sync'); raise SystemExit(0)
base = subprocess.run(['git', 'rev-parse', '1def584'], capture_output=True, text=True, cwd=PROJ).stdout.strip()
diff = subprocess.run(['git', 'diff', '--name-status', base, local_head], capture_output=True, text=True, cwd=PROJ).stdout.strip()
print(diff[:3000])
paths = []
deleted = []
for line in diff.splitlines():
    parts = line.split('\t')
    if len(parts) < 2: continue
    code = parts[0]
    if code.startswith('D'):
        deleted.append(parts[1])
    else:
        paths.append(parts[-1])
print('changed:', len(paths), 'deleted:', len(deleted))

base_tree_sha = gh('GET', f'/git/commits/{remote_head}').json()['tree']['sha']
print('base_tree', base_tree_sha[:10])

# 3) 上传 blob
tree_entries = []
for rel in paths:
    full = os.path.join(PROJ, rel)
    if not os.path.isfile(full):
        print('skip missing', rel); continue
    data = open(full, 'rb').read()
    is_bin = b'\x00' in data[:8000]
    r = gh('POST', '/git/blobs', json={
        'content': base64.b64encode(data).decode('ascii'),
        'encoding': 'base64',
    })
    if r.status_code >= 400:
        print('blob fail', rel, r.status_code, r.text[:120]); raise SystemExit(1)
    tree_entries.append({'path': rel, 'mode': '100644', 'type': 'blob', 'sha': r.json()['sha']})
    if len(tree_entries) % 15 == 0: print('blobs', len(tree_entries), flush=True)
for rel in deleted:
    tree_entries.append({'path': rel, 'mode': '100644', 'type': 'blob', 'sha': None})

r = gh('POST', '/git/trees', json={'base_tree': base_tree_sha, 'tree': tree_entries})
if r.status_code >= 400:
    print('tree fail', r.status_code, r.text[:400]); raise SystemExit(1)
new_tree = r.json()['sha']

# 4) commit + 更新 main
r = gh('POST', '/git/commits', json={'message': msg, 'tree': new_tree, 'parents': [remote_head]})
if r.status_code >= 400:
    print('commit fail', r.status_code, r.text[:400]); raise SystemExit(1)
new_commit = r.json()['sha']
r = gh('PATCH', '/git/refs/heads/main', json={'sha': new_commit, 'force': False})
if r.status_code >= 400:
    print('ref update fail', r.status_code, r.text[:400]); raise SystemExit(1)
print('PUSHED', new_commit[:10])

# 5) 让本地 main 指针跟随（fetch 不需要网络认证；直接用 update-ref）
subprocess.run(['git', 'update-ref', 'refs/heads/main', new_commit], cwd=PROJ, check=False)
print('main ->', new_commit[:10])
