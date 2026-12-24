/** v1.2 成长子页面：智能复习计划 / 学习报告（每日·每周·月度 + 年度） */
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, CalendarClock, RefreshCw, Star, Sparkles, FileBarChart, Target, Medal } from 'lucide-react'
import { db } from '../db'
import { back, navigate } from '../lib/router'
import { loadStats } from '../lib/insights'
import { toggleFavorite, isFavorite } from '../db/appdata'
import { PetFigure } from '../components/PetArt'

function SubTop({ title, desc, right }: { title: string; desc?: string; right?: React.ReactNode }) {
  return (
    <div className="sub-top">
      <button className="back-btn" onClick={() => back()} aria-label="返回上一页"><ArrowLeft size={17} /> 返回</button>
      <div className="grow"><h1>{title}</h1>{desc && <p className="subtitle">{desc}</p>}</div>
      {right}
    </div>
  )
}

/** 智能复习计划：今日复习 / 到期复习 / 未来复习安排 / 复习完成记录（全部来自真实记录） */
export function ReviewPlanPage({ notify }: { notify: (m: string) => void }) {
  const [stats, setStats] = useState<Awaited<ReturnType<typeof loadStats>> | null>(null)
  const wrongs = useLiveQuery(() => db.wrongQuestions.filter((w) => !w.mastered).toArray(), [], [])
  const questions = useLiveQuery(() => db.questions.toArray(), [], [])
  const courses = useLiveQuery(() => db.courses.toArray(), [], [])
  const reload = async () => setStats(await loadStats())
  useEffect(() => { void reload() }, [])
  const cm = new Map(courses.map((c) => [c.id, c.name]))
  const qm = new Map(questions.map((q) => [q.id, q]))

  // 复习安排：按错题更新的时间分桶（今天到期 = 最近 1 天内的错题，明天 = 1-3 天前，本周 = 3-7 天前，更早 = 7 天以上）
  const now = Date.now()
  const DAY = 86400000
  const buckets = [
    { label: '今天到期', desc: '最近 1 天内做错的题', list: (wrongs ?? []).filter((w) => now - w.updatedAt <= DAY) },
    { label: '明天复习', desc: '1–3 天前做错的题', list: (wrongs ?? []).filter((w) => now - w.updatedAt > DAY && now - w.updatedAt <= 3 * DAY) },
    { label: '本周安排', desc: '3–7 天前做错的题', list: (wrongs ?? []).filter((w) => now - w.updatedAt > 3 * DAY && now - w.updatedAt <= 7 * DAY) },
    { label: '长期未掌握', desc: '超过 7 天仍未掌握的错题', list: (wrongs ?? []).filter((w) => now - w.updatedAt > 7 * DAY) },
  ]
  const todayReview = (wrongs ?? []).slice(0, 12)

  return (
    <div className="page">
      <SubTop title="智能复习计划" desc="今日复习 · 到期复习 · 未来复习安排 · 复习完成记录（基于真实错题与答题记录）" right={<button className="btn btn-secondary btn-sm" onClick={async () => { await reload(); notify('已刷新') }}><RefreshCw size={14} /> 刷新</button>} />
      {stats && (
        <div className="card review-plan-head">
          <div className="review-ring" style={{ background: `conic-gradient(var(--blue) ${(stats.reviewToday.rate ?? 0) * 3.6}deg, var(--fill) 0deg)` }}><div className="review-ring-in"><span>{stats.reviewToday.rate === null ? '—' : stats.reviewToday.rate + '%'}</span></div></div>
          <div className="grow"><div className="review-rate-main">今日复习完成率</div><div className="permission-hint">已复习 {stats.reviewToday.done} 题 · 应复习 {stats.reviewToday.due} 题 · 未掌握错题 {(wrongs ?? []).length} 题</div>
            <button className="btn btn-primary btn-sm" style={{ marginTop: 8 }} onClick={() => navigate('learn/wrong')}>去复习错题</button></div>
        </div>
      )}
      <div className="section-title"><span>今日复习题目（优先）</span><span className="tag-note">按错题更新时间</span></div>
      {todayReview.length === 0 ? <div className="card muted center">今天没有待复习的题目</div> : (
        <div className="list">
          {todayReview.map((w) => {
            const q = qm.get(w.questionId)
            return (
              <div key={w.id} className="list-row">
                <span className="icon-badge orange"><CalendarClock size={16} /></span>
                <div className="grow"><div className="title q-list-title">{(q?.content ?? '题目已删除').slice(0, 50)}</div><div className="sub">{cm.get(w.courseId) ?? ''} · 错 {w.errorCount} 次 · 最近 {new Date(w.updatedAt).toLocaleDateString('zh-CN')}</div></div>
                <button className="link-btn" onClick={() => navigate('learn/wrong')}>去重做</button>
              </div>
            )
          })}
        </div>
      )}
      <div className="section-title"><span>未来复习安排</span></div>
      {buckets.map((b) => (
        <div key={b.label} className="card" style={{ marginBottom: 8 }}>
          <div className="review-bucket-head"><b>{b.label}</b><span className="chip">{b.list.length} 题</span></div>
          <div className="permission-hint">{b.desc}{b.list.length === 0 ? ' · 暂无' : ''}</div>
          {b.list.length > 0 && <div className="review-bucket-list">{b.list.slice(0, 6).map((w) => <div key={w.id} className="review-bucket-item">{(qm.get(w.questionId)?.content ?? '已删除').slice(0, 34)} <span className="muted">错 {w.errorCount} 次</span></div>)}</div>}
        </div>
      ))}
      <div className="section-title"><span>复习完成记录（今日已复习）</span></div>
      {stats && stats.reviewToday.done === 0 ? <div className="card muted center">今天还没有复习记录</div> : (
        <div className="card"><div className="permission-hint">今日已复习 {stats?.reviewToday.done ?? 0} 道错题（重做或答对后计入）。累计复习记录与每日完成率可在「成长 → 学习总览」查看。</div></div>
      )}
      <p className="permission-hint" style={{ marginTop: 10 }}>复习安排由错题的最近更新时间自动分桶（今天 / 1–3 天 / 3–7 天 / 7 天以上），不是官方指定计划；答对即视为已掌握，可重新打开错题继续复习。</p>
    </div>
  )
}

/** 学习报告：每日 / 每周 / 月度（真实统计）+ 入口到年度报告 */
export function ReportsPage() {
  const [stats, setStats] = useState<Awaited<ReturnType<typeof loadStats>> | null>(null)
  const [range, setRange] = useState<'day' | 'week' | 'month'>('week')
  const [history, setHistory] = useState<any[]>([])
  useEffect(() => {
    void (async () => {
      setStats(await loadStats())
      const { db } = await import('../db')
      const h = await db.answerHistory.toArray()
      setHistory(h)
    })()
  }, [])
  if (!stats) return <div className="page"><SubTop title="学习报告" /><div className="card muted center">加载中…</div></div>
  const now = Date.now(); const DAY = 86400000
  const span = range === 'day' ? 1 : range === 'week' ? 7 : 30
  const since = now - span * DAY
  const recent = history.filter((a) => a.answeredAt >= since)
  const judged = recent.filter((a) => !a.pending)
  const correct = judged.filter((a) => a.isCorrect).length
  const rate = judged.length ? Math.round((correct / judged.length) * 100) : null
  const days = stats.days30.slice(-span)
  const activeDays = days.filter((d) => d.answers > 0).length
  return (
    <div className="page">
      <SubTop title="学习报告" desc="每日 · 每周 · 月度报告（真实记录）+ 年度报告" />
      <div className="seg-control">
        <button className={range === 'day' ? 'active' : ''} onClick={() => setRange('day')}>今日</button>
        <button className={range === 'week' ? 'active' : ''} onClick={() => setRange('week')}>本周</button>
        <button className={range === 'month' ? 'active' : ''} onClick={() => setRange('month')}>本月</button>
      </div>
      <div className="stats-kpi">
        <div className="kpi"><div className="kpi-v">{recent.length}</div><div className="kpi-l">{range === 'day' ? '今日' : range === 'week' ? '本周' : '本月'}答题</div></div>
        <div className="kpi"><div className="kpi-v">{rate === null ? '—' : rate + '%'}</div><div className="kpi-l">正确率</div></div>
        <div className="kpi"><div className="kpi-v">{activeDays}</div><div className="kpi-l">活跃天数</div></div>
        <div className="kpi"><div className="kpi-v">{stats.streak}</div><div className="kpi-l">连续打卡</div></div>
      </div>
      <div className="card">
        <div className="stat-block-title"><FileBarChart size={15} /> {range === 'day' ? '今日' : range === 'week' ? '近 7 天' : '近 30 天'}每日答题</div>
        <div className="report-bars">
          {(range === 'day' ? days.slice(-1) : days).map((d) => {
            const max = Math.max(1, ...days.map((x) => x.answers))
            return <div key={d.date} className="report-bar-col" title={`${d.date}：${d.answers} 题`}><div className="report-bar" style={{ height: `${Math.round((d.answers / max) * 100)}%` }} /><span>{d.answers || ''}</span><em>{d.label.slice(3)}</em></div>
          })}
        </div>
      </div>
      <div className="card" style={{ marginTop: 10 }}>
        <div className="stat-block-title">关键指标（实测）</div>
        <div className="permission-hint">已判分 {judged.length} 题 · 答对 {correct} 题 · 答错 {judged.length - correct} 题 · 待核实 {recent.filter((a) => a.pending).length} 题</div>
        <div className="permission-hint">累计：答题 {stats.totalAnswers} 次 · 学习天数 {stats.totalDays} 天 · 当前连续 {stats.streak} 天</div>
        <div className="permission-hint">今日复习完成率：{stats.reviewToday.rate === null ? '—' : stats.reviewToday.rate + '%'}（{stats.reviewToday.done}/{stats.reviewToday.due}）</div>
        {stats.pet && <div className="permission-hint">宠物成长：{stats.pet.name} · {stats.pet.stage}阶段 · 经验 {stats.pet.exp}</div>}
      </div>
      <div className="sheet-actions" style={{ marginTop: 10 }}>
        <button className="btn btn-primary btn-sm" onClick={() => navigate('adventure/report')}><Sparkles size={14} /> 年度学习报告（可生成图片）</button>
        <button className="btn btn-secondary btn-sm" onClick={() => navigate('grow/overview')}>学习总览</button>
      </div>
      <p className="permission-hint" style={{ marginTop: 10 }}>报告所有数字来自真实答题/签到/错题记录，数据不足时显示 0 或「—」，不会编造。</p>
    </div>
  )
}

// 给薄弱知识点页用的收藏知识点（导出函数以便复用）
export async function toggleKnowledgeFavorite(params: { name: string; courseId: string }): Promise<boolean> {
  const fav = await toggleFavorite({ kind: 'knowledge', refId: `${params.courseId}:${params.name}`, title: params.name, meta: { courseId: params.courseId } })
  return fav
}
export async function isKnowledgeFavorite(courseId: string, name: string): Promise<boolean> {
  return isFavorite('knowledge', `${courseId}:${name}`)
}
void Star

/** 薄弱知识点选课页 */
export function WeakPicker() {
  const courses = useLiveQuery(() => db.courses.orderBy('name').toArray(), [], [])
  return (
    <div className="page">
      <div className="sub-top"><button className="back-btn" onClick={() => back()}>‹ 返回</button><div className="grow"><h1>薄弱知识点</h1><p className="subtitle">选一门课程查看薄弱知识点并专项训练</p></div></div>
      <div className="list">
        {(courses ?? []).map((c) => (
          <button key={c.id} className="list-row" onClick={() => navigate('grow/weak', { courseId: c.id })}>
            <span className="icon-badge orange"><Target size={21} /></span>
            <div className="grow"><div className="title">{c.name}</div><div className="sub">查看薄弱知识点与专项训练</div></div>
            <Star size={17} className="chevron" />
          </button>
        ))}
      </div>
    </div>
  )
}

/** 学习成就页：等级/积分/勋章/成长记录入口 */
export function AchievementsPage({ go }: { go: (t: any, arg?: any) => void }) {
  const [summary, setSummary] = useState<any>(null)
  const [pet, setPet] = useState<any>(null)
  useEffect(() => {
    void (async () => {
      const { getRewardSummary } = await import('../db/reward')
      const { getPetView } = await import('../db/adventure')
      setSummary(await getRewardSummary())
      try { setPet(await getPetView()) } catch { /* ignore */ }
    })()
  }, [])
  void go
  return (
    <div className="page">
      <div className="sub-top"><button className="back-btn" onClick={() => back()}>‹ 返回</button><div className="grow"><h1>学习成就</h1><p className="subtitle">等级 · 积分 · 勋章 · 成长记录</p></div></div>
      {summary && (
        <div className="card">
          <div className="reward-head"><div className="reward-level"><div><div className="reward-level-name">{summary.level.name}</div><div className="reward-level-sub">累计获得 {summary.totalEarned} 积分 · 余额 {summary.totalPoints}</div></div></div></div>
          <div className="reward-progress"><div className="reward-progress-bar" style={{ width: `${Math.round(summary.level.progress * 100)}%` }} /></div>
          <div className="reward-progress-text">{summary.level.nextName ? `距离「${summary.level.nextName}」还差 ${summary.level.toNext} 积分` : '已达到最高等级'}</div>
        </div>
      )}
      {pet && <div className="card" style={{ marginTop: 10 }}><div className="stat-block-title">宠物成长</div><div className="permission-hint" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><PetFigure artSpecies={pet.artSpecies} species={pet.pet.species} stage={pet.stage.stage} skin={pet.pet.skin} customArt={pet.customArt} size={44} /> <span>{pet.pet.name} · {pet.stage.name}阶段 · 经验 {pet.pet.exp}{pet.stage.next ? `/${pet.stage.next.minExp}` : ''}</span></div></div>}
      <div className="list" style={{ marginTop: 10 }}>
        <button className="list-row" onClick={() => navigate('me/rewards')}><span className="icon-badge orange"><CoinsIcon /></span><div className="grow"><div className="title">积分明细 · 等级 · 成就勋章 · 签到日历</div><div className="sub">我的奖励页</div></div><span className="chevron">›</span></button>
        <button className="list-row" onClick={() => navigate('adventure/medals')}><span className="icon-badge purple"><Medal size={16} /></span><div className="grow"><div className="title">勋章收藏册</div><div className="sub">已获得 / 未解锁 / 隐藏成就</div></div><span className="chevron">›</span></button>
        <button className="list-row" onClick={() => navigate('adventure/pet')}><span className="icon-badge green"><Star size={16} /></span><div className="grow"><div className="title">宠物成长记录</div><div className="sub">阶段、经验与互动</div></div><span className="chevron">›</span></button>
      </div>
    </div>
  )
}

function CoinsIcon() {
  return <Sparkles size={16} />
}
