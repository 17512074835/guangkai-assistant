# -*- coding: utf-8 -*-
"""v1.4.4 重置密码链接修复 E2E（真实浏览器，本地 dist 带 Supabase env）：
  E1 过期/用过的重置链接（#error=access_denied&error_code=otp_expired…）→ 明确中文提示 + 重置密码表单
  E2 提示后地址栏不再残留 error hash（#/me/account）
  E3 正常路由不受影响（带 error hash 打开后能返回首页）
  E4 账号页「重置密码」入口可发送（真实 Supabase：请求 200 即算通过，不实际点邮件链接）
"""
import io, sys
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")
from playwright.sync_api import sync_playwright

U = "http://127.0.0.1:4182/guangkai-assistant/"
EXPIRED = U + "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=1"
results = []
def step(name, ok, detail=""):
    results.append((name, ok)); print(("PASS " if ok else "FAIL ") + name + (" | " + str(detail)[:200] if detail else ""), flush=True)

with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=True)
    ctx = b.new_context(viewport={"width": 430, "height": 932})
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))

    pg.goto(EXPIRED, wait_until="domcontentloaded", timeout=60000)
    found = False
    for _ in range(30):
        pg.wait_for_timeout(200)
        t = pg.locator("body").inner_text()
        if "已失效" in t: found = True; break
    body = pg.locator("body").inner_text()
    step("E1 过期链接给出中文提示（链接已失效，请重新发送）", found and "已失效" in body and "重新发送" in body, [x for x in body.split("\n") if "已失效" in x][:1])
    step("E2 提示后自动进入重置密码表单（可直接重新发一封）", "重置密码" in body and "发送重置邮件" in body, body[:90].replace("\n", " "))
    step("E3 地址栏不再保留 error hash", "error_code" not in pg.evaluate("location.hash") and "access_denied" not in pg.evaluate("location.hash"), pg.evaluate("location.hash")[:80])

    # E4 输入邮箱点「发送重置邮件」→ 请求成功给出已发送提示
    pg.fill("#auth-email", "reset-e2e@example.com")
    pg.locator("button", has_text="发送重置邮件").click()
    sent = False
    for _ in range(40):
        pg.wait_for_timeout(300)
        if "已发送" in pg.locator("body").inner_text(): sent = True; break
    step("E4 填邮箱后「发送重置邮件」可正常请求并提示已发送", sent, pg.locator("body").inner_text()[:120].replace("\n", " "))

    # E5 普通路由仍正常
    pg.goto(U + "#/home", wait_until="domcontentloaded", timeout=60000); pg.wait_for_timeout(2000)
    step("E5 普通路由正常（无 JS 报错）", len(errs) == 0, errs[:2])
    ctx.close(); b.close()

passed = sum(1 for _, ok in results if ok)
print(f"\n===== v1.4.4 重置密码修复验收 {passed}/{len(results)} 通过 =====")
sys.exit(0 if passed == len(results) else 1)
