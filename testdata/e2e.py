# -*- coding: utf-8 -*-
"""用 Playwright 对 preview 站点做端到端验收测试。"""
import json, os, sys, time, traceback
from playwright.sync_api import sync_playwright, expect

BASE = "http://127.0.0.1:4173"
PDF = r"C:\Users\14479\Documents\deepseek-harness\default-workspace\guangkai-assistant\testdata\市场调查与预测-测试题库.pdf"
OUT = r"C:\Users\14479\Documents\deepseek-harness\default-workspace\guangkai-assistant\testdata"
results = []


def step(name, ok, detail=""):
    results.append((name, ok, detail))
    print(("PASS " if ok else "FAIL ") + name + (" | " + detail if detail else ""))


def click_nav(page, name):
    # iPhone 用底部 tabbar，iPad 用左侧 .side-nav；点击当前可见的那个
    for sel in ['nav.tabbar', '.side-nav nav']:
        loc = page.locator(sel).get_by_role("button", name=name, exact=True)
        if loc.count() and loc.first.is_visible():
            loc.first.click()
            return
    page.get_by_role("button", name=name, exact=True).first.click()


def run(p, width, height, label):
    browser = p.chromium.launch(headless=True, executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    ctx = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=2,
                              accept_downloads=True)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

    page.goto(BASE, wait_until="networkidle")
    step(f"[{label}] 首页加载", "广开智能答题助手" in page.content(), page.title())

    # 1. 添加课程
    click_nav(page, "我的课程")
    page.wait_for_timeout(300)
    page.get_by_role("button", name="添加课程").first.click()
    page.fill("#course-name", "大学英语")
    page.fill("#course-desc", "英语词汇与阅读")
    page.get_by_role("button", name="保存").click()
    page.wait_for_timeout(400)
    step(f"[{label}] 添加课程", page.locator(".course-name", has_text="大学英语").count() == 1)

    # 重名拒绝
    page.get_by_role("button", name="添加课程").first.click()
    page.fill("#course-name", " 大学英语 ")
    page.get_by_role("button", name="保存").click()
    page.wait_for_timeout(300)
    err = page.locator(".form-error").first.inner_text() if page.locator(".form-error").count() else ""
    step(f"[{label}] 重名课程被拒绝", "已存在" in err, err)
    page.get_by_role("button", name="取消").click()

    # 再添加一门课
    page.get_by_role("button", name="添加课程").first.click()
    page.fill("#course-name", "计算机应用基础")
    page.get_by_role("button", name="保存").click()
    page.wait_for_timeout(300)

    # 2. 编辑课程
    page.get_by_label("编辑 大学英语").click()
    page.fill("#course-name", "大学英语（一）")
    page.get_by_role("button", name="保存").click()
    page.wait_for_timeout(300)
    step(f"[{label}] 编辑课程", page.locator(".course-name", has_text="大学英语（一）").count() == 1)

    # 3. 搜索
    page.get_by_label("搜索课程").fill("计算机")
    page.wait_for_timeout(200)
    step(f"[{label}] 搜索课程", page.locator(".course-card").count() == 1 and page.locator(".course-name").inner_text() == "计算机应用基础")
    page.get_by_label("清空搜索").click()

    # 4. 打开课程详情，添加题目
    page.locator(".course-card", has_text="大学英语（一）").locator(".course-main").click()
    page.wait_for_timeout(300)
    page.get_by_role("button", name="手动添加题目").click()
    page.fill("#q-content", "The word 'apple' means ______.")
    page.fill("#q-options", "苹果\n香蕉\n橘子\n葡萄")
    page.fill("#q-answer", "A")
    page.fill("#q-exp", "apple = 苹果")
    page.get_by_role("button", name="保存题目").click()
    page.wait_for_timeout(400)
    step(f"[{label}] 手动添加题目", page.locator(".list-row", has_text="apple").count() == 1)

    # 5. 刷新后数据仍在（IndexedDB 持久化）
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(500)
    click_nav(page, "我的课程")
    page.wait_for_timeout(300)
    step(f"[{label}] 刷新后课程仍在", page.locator(".course-name", has_text="大学英语（一）").count() == 1)

    # 6. 进入大学英语（一），导入 PDF 题库
    page.locator(".course-card", has_text="大学英语（一）").locator(".course-main").click()
    page.wait_for_timeout(300)
    page.get_by_role("button", name="导入 PDF 题库").first.click()
    page.wait_for_timeout(300)
    page.locator('input[type=file][accept*="pdf"]').first.set_input_files(PDF)
    page.wait_for_selector(".preview-list", timeout=30000)
    page.wait_for_timeout(500)
    preview_count = page.locator(".preview-item").count()
    step(f"[{label}] PDF 解析并预览", preview_count == 45, f"preview={preview_count}")
    # 确认导入
    page.locator(".sheet button.btn-primary", has_text="确认导入").click()
    page.wait_for_timeout(1500)
    msg = page.locator(".import-msg").first.inner_text() if page.locator(".import-msg").count() else ""
    step(f"[{label}] PDF 导入成功提示", "成功 45" in msg, msg)
    page.get_by_role("button", name="完成").click()
    page.wait_for_timeout(500)
    step(f"[{label}] 课程题目数 46", page.locator(".mini-stat .v").first.inner_text().strip() == "46")

    # 7. 去刷题：选择大学英语（一）
    click_nav(page, "开始刷题")
    page.wait_for_timeout(300)
    page.select_option("#pick-course", label=page.locator("#pick-course option", has_text="大学英语（一）").inner_text())
    page.locator(".page button.btn-primary", has_text="开始刷题").click()
    page.wait_for_timeout(500)
    prog = page.locator(".chip", has_text="第 1 / 46 题").count()
    step(f"[{label}] 开始刷题（题库46<50抽全部）", prog == 1 or page.locator(".chip", has_text="/ 46 题").count() == 1,
         page.locator(".page").first.inner_text()[:80].replace("\n", " "))
    # 提交题目，直到拿到一次「答错」（随机抽题可能先抽到答案待核实的题，不判分）
    got_wrong = False
    for attempt in range(12):
        page.locator(".option").first.click()
        page.get_by_role("button", name="提交答案").click()
        page.wait_for_timeout(400)
        if page.locator(".result-box").count() == 1:
            txt = page.locator(".result-box").inner_text()
            if "回答错误" in txt:
                got_wrong = True
                break
            if "回答正确" in txt:
                # 选对了不重要，继续翻页直到错一次
                pass
        if page.get_by_role("button", name="下一题").count() == 0:
            break
        page.get_by_role("button", name="下一题").click()
        page.wait_for_timeout(250)
    step(f"[{label}] 提交后显示结果", page.locator(".result-box").count() == 1)
    step(f"[{label}] 至少答错一题", got_wrong)
    # 下一题（用当前题号判断是否前进了一题）
    before_txt = page.locator(".chip", has_text="/ 46 题").first.inner_text()
    if page.get_by_role("button", name="下一题").count():
        page.get_by_role("button", name="下一题").click()
        page.wait_for_timeout(300)
    after_txt = page.locator(".chip", has_text="/ 46 题").first.inner_text()
    step(f"[{label}] 下一题前进", before_txt != after_txt, f"{before_txt} -> {after_txt}")
    # 上一题
    page.get_by_role("button", name="上一题").click()
    page.wait_for_timeout(300)
    step(f"[{label}] 返回上一题保留结果", page.locator(".result-box").count() == 1)

    # 8. 结束本轮，看汇总
    page.get_by_role("button", name="结束本轮").click()
    page.wait_for_timeout(400)
    step(f"[{label}] 退出回到选题页", page.locator("#pick-course").count() == 1)

    # 9. 错题本
    click_nav(page, "错题本")
    page.wait_for_timeout(300)
    page.select_option("#wrong-course", label=page.locator("#wrong-course option", has_text="大学英语（一）").inner_text())
    page.wait_for_timeout(300)
    wrong_cards = page.locator(".course-card").count()
    step(f"[{label}] 错题本显示错题", wrong_cards >= 1, f"wrong={wrong_cards}")

    # 10. 我的：统计 + 导出备份
    click_nav(page, "我的")
    page.wait_for_timeout(300)
    step(f"[{label}] 我的页统计", page.locator(".stat-card").count() == 4)
    with page.expect_download() as dl:
        page.locator(".list-row", has_text="导出全部数据").click()
    d = dl.value
    path = os.path.join(OUT, f"backup-{label}.json")
    d.save_as(path)
    data = json.load(open(path, encoding="utf-8"))
    step(f"[{label}] 导出 JSON 备份", data.get("format") == "guangkai-assistant-backup" and len(data.get("courses", [])) == 2,
         f"courses={len(data.get('courses', []))} questions={len(data.get('questions', []))}")

    # 11. 清空数据 → 导入备份恢复
    page.locator(".list-row", has_text="清空全部本地数据").click()
    page.get_by_role("button", name="确认清空").click()
    page.wait_for_timeout(500)
    click_nav(page, "我的课程")
    page.wait_for_timeout(300)
    step(f"[{label}] 清空后课程为空", page.locator(".course-card").count() == 0)
    click_nav(page, "我的")
    page.wait_for_timeout(300)
    page.locator('input[type=file][accept=".json,application/json"]').set_input_files(path)
    page.wait_for_timeout(1200)
    msg = page.locator(".import-msg").first.inner_text() if page.locator(".import-msg").count() else ""
    step(f"[{label}] 导入备份恢复", "导入完成" in msg, msg)
    click_nav(page, "我的课程")
    page.wait_for_timeout(400)
    step(f"[{label}] 恢复后课程回来了", page.locator(".course-name", has_text="大学英语（一）").count() == 1)

    # 12. 删除课程（二次确认）
    page.get_by_label("删除 大学英语（一）").click()
    page.wait_for_timeout(300)
    page.get_by_role("button", name="确认删除").click()
    page.wait_for_timeout(500)
    step(f"[{label}] 删除课程（二次确认）", page.locator(".course-name", has_text="大学英语（一）").count() == 0)

    # 13. 布局检查：无横向滚动条
    overflow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    step(f"[{label}] 无横向溢出", overflow <= 0, f"overflow={overflow}")

    # 截图
    page.screenshot(path=os.path.join(OUT, f"shot-{label}-courses.png"), full_page=True)
    click_nav(page, "首页")
    page.wait_for_timeout(300)
    page.screenshot(path=os.path.join(OUT, f"shot-{label}-home.png"), full_page=True)

    step(f"[{label}] 无页面报错", len(errors) == 0, "; ".join(errors[:3]))
    browser.close()


def main():
    with sync_playwright() as p:
        run(p, 390, 844, "iphone")
        run(p, 1024, 1366, "ipad")
    failed = [r for r in results if not r[1]]
    print(f"\n==== {len(results) - len(failed)}/{len(results)} passed ====")
    for r in failed:
        print("FAILED:", r)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()




