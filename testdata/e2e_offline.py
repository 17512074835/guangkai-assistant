# -*- coding: utf-8 -*-
"""验证 PWA：Service Worker 激活后断网刷新仍可打开、核心功能可用。"""
import os, sys, time
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:4173"
OUT = r"C:\Users\14479\Documents\deepseek-harness\default-workspace\guangkai-assistant\testdata"
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=EDGE)
    ctx = browser.new_context(viewport={"width": 390, "height": 844})
    page = ctx.new_page()
    page.goto(BASE, wait_until="networkidle")
    # 等待 SW 控制页面
    page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.controller !== null", timeout=15000)
    page.reload(wait_until="networkidle")
    sw = page.evaluate("navigator.serviceWorker.controller ? 'controlled' : 'none'")
    print("SW:", sw)
    # 断网
    ctx.set_offline(True)
    page.reload(wait_until="domcontentloaded")
    page.wait_for_timeout(1200)
    title = page.title()
    body = page.locator("body").inner_text()
    print("offline reload title:", title, "| has app name:", "广开智能答题助手" in body)
    # 断网下添加课程（IndexedDB 本地功能）
    if "广开智能答题助手" in body:
        page.locator("nav.tabbar").get_by_role("button", name="我的课程", exact=True).click()
        page.wait_for_timeout(400)
        page.get_by_role("button", name="添加课程").first.click()
        page.fill("#course-name", "离线测试课程")
        page.get_by_role("button", name="保存").click()
        page.wait_for_timeout(500)
        ok = page.locator(".course-name", has_text="离线测试课程").count() == 1
        print("offline add course:", ok)
        page.screenshot(path=os.path.join(OUT, "shot-offline-courses.png"), full_page=True)
    ctx.set_offline(False)
    browser.close()
