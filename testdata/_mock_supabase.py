# -*- coding: utf-8 -*-
"""本地 mock Supabase（仅测试用）：实现应用用到的 Auth + gk_sync REST 端点。
- GET  /auth/v1/settings
- POST /auth/v1/signup, /auth/v1/token?grant_type=password|refresh_token, /auth/v1/logout, /auth/v1/recover, PUT /auth/v1/user
- POST /rest/v1/gk_sync?on_conflict=user_id （upsert，按 Bearer token 的 sub 做 RLS 校验）
- GET  /rest/v1/gk_sync?user_id=eq.<uid>&select=...
- GET  /health, POST /admin/expire_tokens（把某用户的 access token 全部标记过期，用于测试刷新）
启动：python testdata/_mock_supabase.py [port]
"""
import base64, hashlib, hmac, json, os, sys, time, uuid
from typing import Any, Dict, List

from fastapi import FastAPI, Request, Response, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 54321
SECRET = os.environ.get('MOCK_SUPABASE_SECRET', 'mock-secret-key')
ANON_KEY = os.environ.get('MOCK_ANON_KEY', 'mock-anon-key')
ACCESS_TTL = int(os.environ.get('MOCK_ACCESS_TTL', '3600'))

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=['*'],
    allow_methods=['*'],
    allow_headers=['*'],
    allow_credentials=False,
    expose_headers=['*'],
)

users: Dict[str, Dict[str, Any]] = {}       # user_id -> {email, password, ...}
by_email: Dict[str, str] = {}               # email -> user_id
refresh_tokens: Dict[str, Dict[str, Any]] = {}  # refresh_token -> {user_id, revoked}
rows: Dict[str, Dict[str, Any]] = {}        # user_id -> {data, updated_at}
expired_before: Dict[str, int] = {}         # user_id -> access tokens with seq <= this are invalid
_token_seq = 0


def b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).decode().rstrip('=')


def make_jwt(user_id: str, email: str, ttl: int) -> str:
    global _token_seq
    _token_seq += 1
    header = b64u(json.dumps({'alg': 'HS256', 'typ': 'JWT'}).encode())
    payload = b64u(json.dumps({'sub': user_id, 'email': email, 'iat': int(time.time()), 'exp': int(time.time()) + ttl, 'seq': _token_seq}).encode())
    sig = b64u(hmac.new(SECRET.encode(), f'{header}.{payload}'.encode(), hashlib.sha256).digest())
    return f'{header}.{payload}.{sig}'


def parse_jwt(token: str) -> Dict[str, Any]:
    try:
        h, p, s = token.split('.')
        expect = b64u(hmac.new(SECRET.encode(), f'{h}.{p}'.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(expect, s):
            raise ValueError('bad signature')
        payload = json.loads(base64.urlsafe_b64decode(p + '=' * (-len(p) % 4)))
        return payload
    except Exception:
        raise HTTPException(status_code=401, detail='invalid token')


def issue(user_id: str, email: str) -> Dict[str, Any]:
    access = make_jwt(user_id, email, ACCESS_TTL)
    refresh = uuid.uuid4().hex + uuid.uuid4().hex
    refresh_tokens[refresh] = {'user_id': user_id, 'revoked': False}
    return {'access_token': access, 'refresh_token': refresh, 'token_type': 'bearer', 'expires_in': ACCESS_TTL, 'user': {'id': user_id, 'email': email}}


def check_apikey(request: Request) -> None:
    key = request.headers.get('apikey') or ''
    auth = request.headers.get('authorization') or ''
    if key != ANON_KEY:
        raise HTTPException(status_code=401, detail='invalid apikey')


def require_bearer(request: Request) -> Dict[str, Any]:
    check_apikey(request)
    auth = request.headers.get('authorization') or ''
    if not auth.lower().startswith('bearer '):
        raise HTTPException(status_code=401, detail='missing bearer')
    payload = parse_jwt(auth.split(' ', 1)[1])
    uid = payload.get('sub')
    if not uid:
        raise HTTPException(status_code=401, detail='no sub')
    # 过期 / 被强制过期
    if payload.get('exp', 0) < time.time() or payload.get('seq', 0) <= expired_before.get(uid, 0):
        raise HTTPException(status_code=401, detail='token expired')
    return payload


@app.get('/health')
def health():
    return {'ok': True}


@app.get('/auth/v1/settings')
def settings(request: Request):
    check_apikey(request)
    return {'external': {'email': True}, 'mailer_autoconfirm': True}


@app.post('/auth/v1/signup')
async def signup(request: Request):
    check_apikey(request)
    body = await request.json()
    email = str(body.get('email', '')).lower().strip()
    password = str(body.get('password', ''))
    if not email or not password:
        raise HTTPException(status_code=400, detail='email and password required')
    if email in by_email:
        raise HTTPException(status_code=400, detail='User already registered')
    uid = str(uuid.uuid4())
    users[uid] = {'email': email, 'password': password}
    by_email[email] = uid
    return issue(uid, email)


@app.post('/auth/v1/token')
async def token(request: Request, grant_type: str = ''):
    check_apikey(request)
    body = await request.json()
    if grant_type == 'password':
        email = str(body.get('email', '')).lower().strip()
        password = str(body.get('password', ''))
        uid = by_email.get(email)
        if not uid or users[uid]['password'] != password:
            raise HTTPException(status_code=400, detail='Invalid login credentials')
        return issue(uid, email)
    if grant_type == 'refresh_token':
        rt = str(body.get('refresh_token', ''))
        rec = refresh_tokens.get(rt)
        if not rec or rec['revoked']:
            raise HTTPException(status_code=400, detail='Invalid Refresh Token')
        rec['revoked'] = True
        uid = rec['user_id']
        return issue(uid, users[uid]['email'])
    raise HTTPException(status_code=400, detail='unsupported grant_type')


@app.post('/auth/v1/logout')
def logout(request: Request):
    require_bearer(request)
    return Response(status_code=204)


@app.post('/auth/v1/recover')
async def recover(request: Request):
    check_apikey(request)
    return {}


@app.put('/auth/v1/user')
async def update_user(request: Request):
    payload = require_bearer(request)
    body = await request.json()
    uid = payload['sub']
    if body.get('password'):
        users[uid]['password'] = str(body['password'])
    return {'id': uid, 'email': users[uid]['email']}


@app.post('/rest/v1/gk_sync')
async def push(request: Request):
    payload = require_bearer(request)
    body = await request.json()
    uid = payload['sub']
    row_uid = str(body.get('user_id', ''))
    if row_uid != uid:
        raise HTTPException(status_code=403, detail='new row violates row-level security policy')
    now = body.get('updated_at') or time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    rows[uid] = {'user_id': uid, 'data': body.get('data'), 'updated_at': now}
    return Response(status_code=201)


@app.get('/rest/v1/gk_sync')
def pull(request: Request, user_id: str = '', select: str = ''):
    payload = require_bearer(request)
    uid = payload['sub']
    if user_id.startswith('eq.'):
        want = user_id[3:]
        if want != uid:
            raise HTTPException(status_code=403, detail='row-level security: not your row')
    else:
        want = uid
    row = rows.get(want)
    return [row] if row else []


@app.post('/admin/expire_tokens')
async def expire_tokens(request: Request):
    """把某用户的现有 access token 全部标记过期（测试 refresh_token 续期用）"""
    body = await request.json()
    uid = body.get('user_id')
    if not uid and body.get('email'):
        uid = by_email.get(str(body['email']).lower())
    if not uid:
        raise HTTPException(status_code=404, detail='user not found')
    expired_before[uid] = _token_seq
    return {'ok': True, 'user_id': uid}


@app.get('/admin/stats')
def stats():
    return {'users': len(users), 'rows': list(rows.keys()), 'row_sizes': {k: len(json.dumps(v.get('data') or {})) for k, v in rows.items()}}



@app.get('/admin/row')
def admin_row(email: str = ''):
    """测试辅助：按邮箱看云端快照的关键计数与答题题目 id（不用于生产）"""
    uid = by_email.get(email.lower())
    if not uid:
        raise HTTPException(status_code=404, detail='user not found')
    row = rows.get(uid)
    if not row:
        return {'exists': False}
    d = row.get('data') or {}
    return {
        'exists': True,
        'updated_at': row.get('updated_at'),
        'counts': {k: len(d.get(k) or []) for k in ['courses', 'questions', 'answerHistory', 'wrongQuestions', 'rewardLedger', 'rewardDays', 'pets', 'rounds']},
        'answerQuestionIds': [a.get('questionId') for a in (d.get('answerHistory') or [])],
        'wrongQuestionIds': [w.get('questionId') for w in (d.get('wrongQuestions') or [])],
        'hasProfile': any(m.get('key') == 'profile' for m in (d.get('appMeta') or [])),
    }


if __name__ == '__main__':
    print(f'mock supabase on http://127.0.0.1:{PORT}', flush=True)
    uvicorn.run(app, host='127.0.0.1', port=PORT, log_level='warning')
