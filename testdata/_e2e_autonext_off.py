# -*- coding: utf-8 -*-
"""E2E 辅助：默认关闭「选完答案自动下一题」（v1.4.3 起该选项默认开启）。

老脚本的流程是「点选项 → 点提交答案 → 看结果」，自动提交会打乱这些断言；
在创建 browser 后调用 patch_browser(b) 即可给每个 context 注入 localStorage 初始值，把 autoNext 关掉。
新的 v1.4.3 验收脚本不调用它（要验证默认开启的行为）。
"""

INIT_JS = """
(() => {
  try {
    const k = 'gk-prefs';
    let p = {};
    try { p = JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch (_) { p = {}; }
    if (!('autoNext' in p)) { p.autoNext = false; localStorage.setItem(k, JSON.stringify(p)); }
  } catch (_) { /* ignore */ }
})();
"""


def patch_browser(b):
    """Wrap browser.new_context so every context gets the autoNext=false init script."""
    orig = b.new_context

    def new_context(*args, **kwargs):
        ctx = orig(*args, **kwargs)
        try:
            ctx.add_init_script(INIT_JS)
        except Exception:
            pass
        return ctx

    try:
        b.new_context = new_context
    except Exception:
        pass
    return b
