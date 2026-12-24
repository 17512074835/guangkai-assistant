# 广开智能答题助手

广东开放大学学习者的刷题 PWA：课程管理、独立题库、PDF 导入、随机刷题、错题本与备份恢复。

## 在线使用（GitHub Pages 固定地址）

https://17512074835.github.io/guangkai-assistant/

首次在手机 / 电脑打开会自动载入内置题库（8 门课 · 2072 题）；也可在「我的」里手动一键载入。

- iPhone / iPad：Safari 打开上面地址 → 分享 → 添加到主屏幕，之后像 App 一样全屏运行，离线可用。
- 数据保存在本机 IndexedDB，可在「我的 → 导出全部数据」备份为 JSON。

## 本地开发（Windows 11，Node 20+）

```powershell
npm install
npm run dev        # http://127.0.0.1:5173
npm run build      # 产物在 dist/
npm run preview    # 预览构建产物
npm run test       # 单元测试（vitest）
```

## 部署

推送到 `main` 分支后，GitHub Actions 自动构建并发布到 GitHub Pages（见 `.github/workflows/deploy.yml`）。
构建时通过 `BASE_PATH=/guangkai-assistant/` 指定子路径。

## 功能

- 课程管理：新建 / 编辑 / 删除（级联清理）/ 搜索 / 排序，课程名不重复
- 题库：手动添加 / 编辑 / 删除 / 搜索 / 判重；单选、多选、判断、填空、简答
- PDF 导入：浏览器内 pdf.js 提取文字 → 自动识别题干、选项、答案、解析 → 预览确认后写入；扫描件会明确提示
- 刷题：按课程随机抽 50 题（不足 50 抽全部），无重复；多选需完整匹配；答案待核实不判分；简答/填空按文字作答、对照参考答案自评\n- 网页抓题：粘贴试答回顾页 HTML 源码 / 书签工具一键抓取导出 JSON / 预览后导入\n- AI 讲解：填自己的 DeepSeek API Key 后，在刷题结果页让 AI 讲解（Key 只存本机）
- 错题本：按课程隔离，自动收录、累计错误次数、答对标记掌握、可重新作答
- 备份：导出全部 JSON、导入恢复（校验结构、重复跳过、失败不破坏原数据）
- PWA：Service Worker 离线缓存，断网可用
