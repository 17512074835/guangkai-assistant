import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Sun, Moon, Download, Upload, Trash2, Database, Info, ShieldCheck, Clock, BookOpen } from 'lucide-react'
import { db, exportAll, importBackup, clearAllData, InvalidBackupError } from '../db'
import type { Tab } from '../App'

export function MePage({
  dark,
  setDark,
  notify,
  go,
}: {
  dark: boolean
  setDark: (v: boolean) => void
  notify: (m: string) => void
  go: (tab: Tab, courseId?: string | null) => void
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

  /** 载入随应用发布的内置题库（手机端首次使用一键获得 8 门课程 2072 题） */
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
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const d = new Date()
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`
    a.href = url
    a.download = `广开助手-备份-${stamp}.json`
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
      const msg = `导入完成：新增课程 ${r.addedCourses} 门（跳过重复 ${r.skippedCourses} 门），新增题目 ${r.addedQuestions} 道（跳过重复 ${r.skippedQuestions} 道）。`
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

      <div className="section-title">数据备份与恢复</div>
      <div className="list">
        {stats.courses === 0 && (
          <button className="list-row" onClick={loadBuiltin} disabled={builtinBusy}>
            <span className="icon-badge blue"><Database size={18} /></span>
            <div className="grow">
              <div className="title">{builtinBusy ? '正在载入内置题库…' : '一键载入内置题库（8 门课 · 2072 题）'}</div>
              <div className="sub">第一次在手机上使用点这里：电子商务、经济学、人力资源、统计、财务管理、市场营销、市场调查、客户服务</div>
            </div>
          </button>
        )}
        <button className="list-row" onClick={doExport}>
          <span className="icon-badge blue"><Download size={18} /></span>
          <div className="grow">
            <div className="title">导出全部数据（JSON 备份）</div>
            <div className="sub">课程、题目、错题、答题记录、刷题轮次</div>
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
            <div className="sub">第一版 v0.2.0 · PWA · 数据保存在本机 IndexedDB</div>
          </div>
        </div>
        <div className="list-row">
          <span className="icon-badge blue"><ShieldCheck size={18} /></span>
          <div className="grow">
            <div className="title">AI 与联网搜索</div>
            <div className="sub">暂未接入；当前版本完全离线可用，不调用外部接口</div>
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
