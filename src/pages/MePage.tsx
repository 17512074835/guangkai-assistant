import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Sun, Moon, Download, Upload, Trash2, Database, Info, ShieldCheck, Clock, BookOpen, Sparkles, Search as SearchIcon } from 'lucide-react'
import { db, exportAll, importBackup, clearAllData, InvalidBackupError } from '../db'
import { loadAiSettings, saveAiSettings, clearAiSettings, type AiSettings } from '../lib/ai'
import { loadSearchSettings, saveSearchSettings, clearSearchSettings, PROVIDER_LABELS, DEFAULT_SEARXNG_ENDPOINT, type SearchSettings, type SearchProviderId } from '../lib/search'
import type { Tab } from '../App'
import { APP_VERSION } from '../version'
import { saveNativeText, isNativeApp } from '../lib/nativeApp'

export function MePage({
  dark,
  setDark,
  notify,
  go,
}: {
  dark: boolean
  setDark: (v: boolean) => void
  notify: (m: string) => void
  go: (tab: Tab, courseId?: any, section?: string) => void
}) {
  const stats = useLiveQuery(async () => {
    const [courses, questions, wrongs, history, rounds] = await Promise.all([
      db.courses.count(), db.questions.count(), db.wrongQuestions.count(), db.answerHistory.count(), db.rounds.count(),
    ])
    const allHistory = await db.answerHistory.toArray()
    const judged = allHistory.filter((a) => !a.pending)
    const correct = judged.filter((a) => a.isCorrect).length
    const rate = judged.length ? Math.round((correct / judged.length) * 100) : null
    return { courses, questions, wrongs, history, rounds, rate }
  }, [], { courses: 0, questions: 0, wrongs: 0, history: 0, rounds: 0, rate: null as number | null })

  const perCourse = useLiveQuery(async () => {
    const [courses, history, wrongs] = await Promise.all([db.courses.toArray(), db.answerHistory.toArray(), db.wrongQuestions.toArray()])
    return courses
      .map((c) => {
        const hs = history.filter((a) => a.courseId === c.id)
        const judged = hs.filter((a) => !a.pending)
        const correct = judged.filter((a) => a.isCorrect).length
        return {
          id: c.id,
          name: c.name,
          answered: hs.length,
          rate: judged.length ? Math.round((correct / judged.length) * 100) : null,
          wrong: wrongs.filter((w) => w.courseId === c.id && !w.mastered).length,
        }
      })
      .sort((a, b) => b.answered - a.answered || a.name.localeCompare(b.name, 'zh-Hans-CN'))
  }, [], [])

  const recentRounds = useLiveQuery(() =>
    db.rounds.orderBy('startedAt').reverse().limit(10).toArray(), [], [])
  const courses = useLiveQuery(() => db.courses.toArray(), [], [])
  const courseName = (id: string) => courses?.find((c) => c.id === id)?.name ?? '已删除的课程'

  const [importing, setImporting] = useState(false)
  const [importMsg, setImportMsg] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [inputKey, setInputKey] = useState(0)
  const [builtinBusy, setBuiltinBusy] = useState(false)
  const [ai, setAi] = useState<AiSettings>(() => loadAiSettings())
  const [aiKeyInput, setAiKeyInput] = useState('')
  const [aiModel, setAiModel] = useState<AiSettings['model']>(() => loadAiSettings().model)
  const [aiSaved, setAiSaved] = useState('')
  const [search, setSearch] = useState<SearchSettings>(() => loadSearchSettings())
  const [searchKeyInput, setSearchKeyInput] = useState('')
  const [searchSaved, setSearchSaved] = useState('')
  const [testingSearch, setTestingSearch] = useState(false)

  const saveSearch = () => {
    const next: SearchSettings = {
      provider: search.provider,
      apiKey: search.provider === 'searxng' ? '' : (searchKeyInput.trim() || search.apiKey),
      endpoint: search.provider === 'searxng' ? (search.endpoint.trim() || DEFAULT_SEARXNG_ENDPOINT) : '',
    }
    if (next.provider !== 'searxng' && !next.apiKey) {
      setSearchSaved('请填写该搜索服务的 API Key')
      return
    }
    saveSearchSettings(next)
    setSearch(next)
    setSearchKeyInput('')
    setSearchSaved(next.provider === 'searxng' ? `已保存：SearXNG（${next.endpoint}）` : `已保存：${PROVIDER_LABELS[next.provider]}，Key 只保存在本机`)
  }

  const removeSearch = () => {
    clearSearchSettings()
    setSearch({ provider: 'searxng', apiKey: '', endpoint: DEFAULT_SEARXNG_ENDPOINT })
    setSearchKeyInput('')
    setSearchSaved('已清除保存的搜索设置，恢复默认 SearXNG 公开实例（免 Key）')
  }

  const testSearch = async () => {
    if (testingSearch) return
    setTestingSearch(true)
    setSearchSaved('')
    try {
      const { webSearch } = await import('../lib/search')
      const cfg: SearchSettings = {
        provider: search.provider,
        apiKey: search.provider === 'searxng' ? '' : (searchKeyInput.trim() || search.apiKey),
        endpoint: search.provider === 'searxng' ? (search.endpoint.trim() || DEFAULT_SEARXNG_ENDPOINT) : '',
      }
      const r = await webSearch('电子商务 B2C 定义', cfg, 3)
      setSearchSaved(`连接成功，返回 ${r.length} 条结果${r[0] ? '：' + r[0].title.slice(0, 40) : ''}`)
    } catch (e) {
      setSearchSaved(`连接失败：${e instanceof Error ? e.message : '未知错误'}`)
    } finally {
      setTestingSearch(false)
    }
  }

  const saveAi = () => {
    const key = aiKeyInput.trim() || ai.apiKey
    if (!key) {
      setAiSaved('请先填写 DeepSeek API Key')
      return
    }
    const next: AiSettings = { apiKey: key, model: aiModel }
    saveAiSettings(next)
    setAi(next)
    setAiKeyInput('')
    setAiSaved(`已保存（${next.model}）。API Key 只保存在这台设备的浏览器里。`)
  }

  const removeAi = () => {
    clearAiSettings()
    setAi({ apiKey: '', model: 'deepseek-chat' })
    setAiKeyInput('')
    setAiModel('deepseek-chat')
    setAiSaved('已清除本机保存的 API Key')
  }

  /** 载入随应用发布的内置题库（手机端首次使用一键获得全部内置课程与题目） */
  const loadBuiltin = async () => {
    if (builtinBusy) return
    setImportMsg('')
    setBuiltinBusy(true)
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}builtin-backup.json`)
      if (!res.ok) throw new Error(`下载内置题库失败（HTTP ${res.status}）`)
      const parsed = await res.json()
      const r = await importBackup(parsed)
      setImportMsg(`内置题库已载入：新增课程 ${r.addedCourses} 门（已存在跳过 ${r.skippedCourses} 门），新增题目 ${r.addedQuestions} 道（跳过 ${r.skippedQuestions} 道）。`)
      notify('内置题库已载入')
    } catch (e) {
      setImportMsg(`内置题库载入失败：${e instanceof Error ? e.message : '未知错误'}`)
    } finally {
      setBuiltinBusy(false)
    }
  }

  const doExport = async () => {
    const data = await exportAll()
    const text = JSON.stringify(data, null, 2)
    const d = new Date()
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`
    // iOS 原生端：写入沙盒 Cache 并弹出系统分享面板（存储到「文件」/ AirDrop / 拷贝）
    const name = `广开助手-备份-${stamp}.json`
    const nativeRes = await saveNativeText(name, text)
    if (nativeRes === 'shared') {
      notify(`已导出 ${data.courses.length} 门课程、${data.questions.length} 道题（原生分享：可「存储到文件」）`)
      return
    }
    if (nativeRes === 'cancel') { notify('已取消分享（未导出文件）'); return }
    if (nativeRes === 'error' && isNativeApp()) { notify('原生分享不可用，正在改用浏览器下载'); }
    const blob = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    notify(`已导出 ${data.courses.length} 门课程、${data.questions.length} 道题`)
  }

  const onFile = async (file: File | null) => {
    if (!file || importing) return
    setImportMsg('')
    setImporting(true)
    try {
      const text = await file.text()
      let parsed: unknown
      try {
        parsed = JSON.parse(text)
      } catch {
        throw new InvalidBackupError('文件不是合法的 JSON')
      }
      const r = await importBackup(parsed)
      const msg = `导入完成：新增课程 ${r.addedCourses} 门（跳过重复 ${r.skippedCourses} 门），新增题目 ${r.addedQuestions} 道（跳过重复 ${r.skippedQuestions} 道），打卡记录 ${r.addedRewardDays} 天、积分流水 ${r.addedRewardLedger} 条、成就 ${r.addedRewardAchievements} 个。`
      setImportMsg(msg)
      notify('备份已导入')
    } catch (e) {
      setImportMsg(`导入失败：${e instanceof Error ? e.message : '未知错误'}（原有数据未受影响）`)
    } finally {
      setImporting(false)
      setInputKey((k) => k + 1)
    }
  }

  const doClear = async () => {
    await clearAllData()
    setConfirmClear(false)
    notify('本地数据已清空')
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>我的</h1>
          <p className="subtitle">备份、外观与使用统计</p>
        </div>
      </div>

      {/* 统计 */}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-top"><span>已添加课程</span><Database size={16} /></div>
          <div className="stat-value">{stats.courses}<span className="stat-unit">门</span></div>
        </div>
        <div className="stat-card">
          <div className="stat-top"><span>题库总题数</span><Database size={16} /></div>
          <div className="stat-value">{stats.questions}<span className="stat-unit">题</span></div>
        </div>
        <div className="stat-card">
          <div className="stat-top"><span>累计答题</span><Clock size={16} /></div>
          <div className="stat-value">{stats.history}<span className="stat-unit">次</span></div>
        </div>
        <div className="stat-card">
          <div className="stat-top"><span>错题记录</span><ShieldCheck size={16} /></div>
          <div className="stat-value">{stats.wrongs}<span className="stat-unit">题</span></div>
        </div>
      </div>

      <div className="section-title">刷题统计</div>
      <div className="list">
        <div className="list-row">
          <span className="icon-badge blue"><Clock size={17} /></span>
          <div className="grow">
            <div className="title">累计正确率</div>
            <div className="sub">已判分 {stats.history} 题</div>
          </div>
          <div style={{ fontWeight: 700, fontSize: 18 }}>{stats.rate === null ? '—' : stats.rate + '%'}</div>
        </div>
        <div className="list-row">
          <span className="icon-badge purple"><Clock size={17} /></span>
          <div className="grow">
            <div className="title">刷题轮次</div>
            <div className="sub">每轮最多 50 题，答错自动进错题本</div>
          </div>
          <div style={{ fontWeight: 700, fontSize: 18 }}>{stats.rounds}</div>
        </div>
      </div>{(perCourse ?? []).some((c) => c.answered > 0) && (
        <>
          <div className="section-title">各课程答题情况</div>
          <div className="list">
            {(perCourse ?? []).filter((c) => c.answered > 0).map((c) => (
              <div className="list-row" key={c.id}>
                <span className="icon-badge blue"><BookOpen size={17} /></span>
                <div className="grow">
                  <div className="title">{c.name}</div>
                  <div className="sub">已答 {c.answered} 题 · 正确率 {c.rate === null ? '—' : c.rate + '%'} · 错题 {c.wrong}</div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="section-title">AI 辅导（DeepSeek）</div>
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <span className="icon-badge purple"><Sparkles size={18} /></span>
          <div className="grow">
            <div style={{ fontWeight: 600 }}>AI 讲解题目</div>
            <div className="permission-hint" style={{ marginTop: 2 }}>
              在刷题结果页点「让 AI 讲解这道题」，由 DeepSeek 讲解为什么选这个答案。
            </div>
          </div>
        </div>
        <div className="field">
          <label htmlFor="ai-key">DeepSeek API Key</label>
          <input
            id="ai-key"
            className="input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={ai.apiKey ? `已保存（${ai.apiKey.slice(0, 6)}…${ai.apiKey.slice(-4)}），留空则不修改` : 'sk-…'}
            value={aiKeyInput}
            onChange={(e) => setAiKeyInput(e.target.value)}
          />
          <div className="permission-hint">
            在 platform.deepseek.com 申请；只保存在本机浏览器 localStorage，不会写进代码仓库，也不会上传到服务器。共用他人设备时请不要保存。
          </div>
        </div>
        <div className="field">
          <label htmlFor="ai-model">模型</label>
          <select id="ai-model" className="input" value={aiModel} onChange={(e) => setAiModel(e.target.value as AiSettings['model'])}>
            <option value="deepseek-chat">deepseek-chat（快，便宜，推荐）</option>
            <option value="deepseek-reasoner">deepseek-reasoner（推理更强，更慢更贵）</option>
          </select>
        </div>
        {aiSaved && <div className="permission-hint" role="status" style={{ marginBottom: 8 }}>{aiSaved}</div>}
        <div className="sheet-actions">
          {ai.apiKey && <button className="btn btn-secondary" type="button" onClick={removeAi}>清除 Key</button>}
          <button className="btn btn-primary" type="button" onClick={saveAi}>保存</button>
        </div>
      </div>

      <div className="section-title">答案核查设置（联网搜索）</div>
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <span className="icon-badge blue"><SearchIcon size={18} /></span>
          <div className="grow">
            <div style={{ fontWeight: 600 }}>联网核查答案用的搜索服务</div>
            <div className="permission-hint" style={{ marginTop: 2 }}>
              核查只比对「明确写出答案」的网页（官方/教材来源优先），不会用 AI 猜测，也不会自动改题目答案。
            </div>
          </div>
        </div>
        <div className="field">
          <label htmlFor="search-provider">搜索服务</label>
          <select id="search-provider" className="input" value={search.provider} onChange={(e) => { setSearch({ ...search, provider: e.target.value as SearchProviderId }); setSearchSaved('') }}>
            {(Object.keys(PROVIDER_LABELS) as SearchProviderId[]).map((p) => (
              <option key={p} value={p}>{PROVIDER_LABELS[p]}</option>
            ))}
          </select>
        </div>
        {search.provider === 'searxng' ? (
          <div className="field">
            <label htmlFor="search-endpoint">SearXNG 实例地址</label>
            <input id="search-endpoint" className="input" value={search.endpoint || DEFAULT_SEARXNG_ENDPOINT} onChange={(e) => setSearch({ ...search, endpoint: e.target.value })} placeholder={DEFAULT_SEARXNG_ENDPOINT} spellCheck={false} />
            <div className="permission-hint">默认用公开实例 searxng.world（免 Key，JSON 输出）；若不稳定可换成你自己的 SearXNG 地址（需开启 format=json）。</div>
          </div>
        ) : (
          <div className="field">
            <label htmlFor="search-key">{PROVIDER_LABELS[search.provider].split('（')[0]} API Key</label>
            <input id="search-key" className="input" type="password" autoComplete="off" spellCheck={false}
              placeholder={search.apiKey ? `已保存（${search.apiKey.slice(0, 4)}…${search.apiKey.slice(-4)}），留空则不修改` : '粘贴 API Key'}
              value={searchKeyInput} onChange={(e) => setSearchKeyInput(e.target.value)} />
            <div className="permission-hint">只保存在本机浏览器 localStorage，不写进代码仓库、不上传服务器。</div>
          </div>
        )}
        {searchSaved && <div className="permission-hint" role="status" style={{ marginBottom: 8 }}>{searchSaved}</div>}
        <div className="sheet-actions">
          <button className="btn btn-secondary" type="button" onClick={testSearch} disabled={testingSearch}>{testingSearch ? '测试中…' : '测试连接'}</button>
          {search.apiKey && <button className="btn btn-secondary" type="button" onClick={removeSearch}>清除</button>}
          <button className="btn btn-primary" type="button" onClick={saveSearch}>保存</button>
        </div>
      </div>

      <div className="section-title">每日打卡与奖励</div>
      <div className="list">
        <button className="list-row" onClick={() => go('adventure', 'home')}>
          <span className="icon-badge purple"><Sparkles size={18} /></span>
          <div className="grow">
            <div className="title">学习冒险乐园</div>
            <div className="sub">宠物 · 每日宝箱 · 每日挑战 · 知识地图 · 勋章收藏册 · 装扮 · AI 伙伴 · 年度报告</div>
          </div>
        </button>
      </div>
      <div className="list">
        <button className="list-row" onClick={() => go('rewards')}>
          <span className="icon-badge orange"><Sparkles size={18} /></span>
          <div className="grow">
            <div className="title">我的奖励 · 积分 / 等级 / 成就勋章墙</div>
            <div className="sub">查看积分余额与明细、等级进度、历史签到日历、成就勋章</div>
          </div>
        </button>
      </div>

      <div className="section-title">数据备份与恢复</div>
      <div className="list">
        {stats.courses === 0 && (
          <button className="list-row" onClick={loadBuiltin} disabled={builtinBusy}>
            <span className="icon-badge blue"><Database size={18} /></span>
            <div className="grow">
              <div className="title">{builtinBusy ? '正在载入内置题库…' : '一键载入内置题库（10 门课 · 3164 题）'}</div>
              <div className="sub">第一次在手机上使用点这里：电子商务、经济学、人力资源、统计、财务管理、市场营销、市场调查、客户服务</div>
            </div>
          </button>
        )}
        <button className="list-row" onClick={doExport}>
          <span className="icon-badge blue"><Download size={18} /></span>
          <div className="grow">
            <div className="title">导出全部数据（JSON 备份）</div>
            <div className="sub">课程、题目、错题、答题记录、刷题轮次、模拟考试、核查记录、积分与打卡</div>
          </div>
        </button>
        <label className="list-row" style={{ cursor: 'pointer' }}>
          <span className="icon-badge green"><Upload size={18} /></span>
          <div className="grow">
            <div className="title">{importing ? '正在导入…' : '从 JSON 备份恢复'}</div>
            <div className="sub">导入前校验文件结构；重复课程自动跳过，不覆盖现有数据</div>
          </div>
          <input
            key={inputKey}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            disabled={importing}
            onChange={(e) => onFile(e.target.files?.[0] ?? null)}
          />
        </label>
      </div>
      {importMsg && (
        <div className={`import-msg ${importMsg.startsWith('导入失败') ? 'bad' : 'ok'}`} role="status">
          {importMsg}
        </div>
      )}

      <div className="section-title">最近刷题记录</div>
      {recentRounds && recentRounds.length > 0 ? (
        <div className="list">
          {recentRounds.map((r) => (
            <div className="list-row" key={r.id}>
              <span className="icon-badge purple"><Clock size={17} /></span>
              <div className="grow">
                <div className="title">{courseName(r.courseId)} · {r.mode === 'wrong' ? '错题练习' : '随机刷题'}</div>
                <div className="sub">{new Date(r.startedAt).toLocaleString('zh-CN')} · 抽了 {r.questionIds.length} 题 · {r.status === 'finished' ? '已完成' : '进行中'}</div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="list">
          <div className="list-row">
            <span className="icon-badge purple"><Clock size={17} /></span>
            <div className="grow">
              <div className="title">还没有刷题记录</div>
              <div className="sub">去「开始刷题」选一门课程开始吧</div>
            </div>
            <button className="link-btn" onClick={() => go('answer')}>去刷题</button>
          </div>
        </div>
      )}

      <div className="section-title">设置</div>
      <div className="list">
        <button className="list-row" onClick={() => setDark(!dark)}>
          <span className="icon-badge orange">{dark ? <Moon size={18} /> : <Sun size={18} />}</span>
          <div className="grow">
            <div className="title">外观</div>
            <div className="sub">当前：{dark ? '深色模式' : '浅色模式'}（点击切换）</div>
          </div>
        </button>
        <button className="list-row" onClick={() => go('settings')}>
          <span className="icon-badge blue"><Sun size={18} /></span>
          <div className="grow">
            <div className="title">个性化设置</div>
            <div className="sub">主题（浅色/深色/跟随系统）· 字号 · 动画 · 音效 · 宠物互动 · 首页布局</div>
          </div>
        </button>
        <button className="list-row" onClick={() => go('stats')}>
          <span className="icon-badge green"><Database size={18} /></span>
          <div className="grow">
            <div className="title">学习数据统计</div>
            <div className="sub">课程掌握度 · 近 7/30 天趋势 · 正确率 · 错题 · 积分曲线 · 宠物成长</div>
          </div>
        </button>
        <button className="list-row" onClick={() => go('search')}>
          <span className="icon-badge purple"><SearchIcon size={18} /></span>
          <div className="grow">
            <div className="title">全局题目搜索</div>
            <div className="sub">按关键词/课程/题型/核实状态/掌握状态找题，支持按错误次数排序</div>
          </div>
        </button>
        <button className="list-row" onClick={() => go('quality')}>
          <span className="icon-badge orange"><ShieldCheck size={18} /></span>
          <div className="grow">
            <div className="title">题库质量管理</div>
            <div className="sub">全量质检 · 异常题目 · 编辑留痕与恢复 · 用户纠错反馈 · 题库统计</div>
          </div>
        </button>
        <button className="list-row" onClick={() => go('review')}>
          <span className="icon-badge green"><Sparkles size={18} /></span>
          <div className="grow">
            <div className="title">答案审核中心</div>
            <div className="sub">联网搜题 + AI 审核建议 · 人工确认后才写入题库（原答案可恢复）</div>
          </div>
        </button>
        <button className="list-row" onClick={() => setConfirmClear(true)}>
          <span className="icon-badge red"><Trash2 size={18} /></span>
          <div className="grow">
            <div className="title" style={{ color: 'var(--red)' }}>清空全部本地数据</div>
            <div className="sub">不可撤销，建议先导出备份</div>
          </div>
        </button>
      </div>

      <div className="section-title">关于</div>
      <div className="list about-list">
        <div className="list-row">
          <span className="icon-badge blue"><Info size={18} /></span>
          <div className="grow">
            <div className="title">广开智能答题助手</div>
            <div className="sub">v{APP_VERSION} · PWA · 数据保存在本机 IndexedDB</div>
          </div>
        </div>
        <div className="list-row">
          <span className="icon-badge blue"><ShieldCheck size={18} /></span>
          <div className="grow">
            <div className="title">AI 与联网搜索</div>
            <div className="sub">AI 讲解需自己填 DeepSeek Key；答案核查用联网搜索（默认 SearXNG 免 Key）</div>
          </div>
        </div>
      </div>

      <p className="permission-hint center" style={{ marginTop: 20 }}>
        题目来源与解析来自你自己导入的题库文件；无答案的题目会标为「答案待核实」，不会自动编造。
      </p>

      {confirmClear && (
        <div className="overlay" onClick={() => setConfirmClear(false)} role="presentation">
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="确认清空">
            <h2>清空全部本地数据？</h2>
            <p className="sheet-sub">所有课程、题目、错题和答题记录都会被删除，且无法恢复。建议先在「数据备份与恢复」导出 JSON。</p>
            <div className="sheet-actions">
              <button className="btn btn-secondary" onClick={() => setConfirmClear(false)}>取消</button>
              <button className="btn btn-danger" onClick={doClear}>确认清空</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
