/** 学习数据统计页（v1.0）：各课程掌握度、近7/30天趋势、正确率、错题、今日复习完成率、连续学习、积分曲线、宠物成长 —— 全部真实数据 */
import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, TrendingUp, BookOpen, Target, Flame, Coins, PawPrint, BarChart3, RefreshCw } from 'lucide-react'
import { loadStats, type StatsData } from '../lib/insights'
import type { Tab } from '../App'

function LineChart({ points, height = 140, color = 'var(--blue)', labelKey = 'value', highlight = false }: { points: { label: string; value: number | null }[]; height?: number; color?: string; labelKey?: string; highlight?: boolean }) {
  const W = 640, H = height, P = 22
  const valid = points.filter((p) => p.value !== null) as { label: string; value: number }[]
  const max = Math.max(1, ...valid.map((p) => p.value))
  const min = 0
  const stepX = points.length > 1 ? (W - P * 2) / (points.length - 1) : 0
  const xy = (i: number, v: number) => [P + i * stepX, H - 20 - ((v - min) / (max - min)) * (H - 36)] as const
  let d = ''
  let pen = false
  points.forEach((p, i) => {
    if (p.value === null) { pen = false; return }
    const [x, y] = xy(i, p.value)
    d += `${pen ? ' L' : ' M'}${x.toFixed(1)} ${y.toFixed(1)}`
    pen = true
  })
  const last = valid.length - 1
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="stat-chart" role="img" aria-label={`${labelKey} 趋势图`}>
      {[0.25, 0.5, 0.75, 1].map((r) => (
        <line key={r} x1={P} x2={W - P} y1={H - 20 - r * (H - 36)} y2={H - 20 - r * (H - 36)} stroke="var(--separator)" strokeWidth="1" strokeDasharray="3 4" />
      ))}
      {valid.length > 0 && <path d={d} fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />}
      {points.map((p, i) => {
        if (p.value === null) return null
        const [x, y] = xy(i, p.value)
        return <circle key={i} cx={x} cy={y} r={i === last || highlight ? 4 : 2.4} fill={color} />
      })}
      {valid.length === 0 && <text x={W / 2} y={H / 2} textAnchor="middle" fill="var(--text-tertiary)" fontSize="14">暂无数据</text>}
      <text x={P} y={H - 4} fontSize="11" fill="var(--text-tertiary)">{points[0]?.label ?? ''}</text>
      <text x={W - P} y={H - 4} fontSize="11" fill="var(--text-tertiary)" textAnchor="end">{points[points.length - 1]?.label ?? ''}</text>
      <text x={P} y={14} fontSize="11" fill="var(--text-tertiary)">最高 {valid.length ? Math.max(...valid.map((p) => p.value)) : '—'}</text>
    </svg>
  )
}

function BarChart({ points, color = 'var(--green)', height = 140 }: { points: { label: string; value: number }[]; color?: string; height?: number }) {
  const W = 640, H = height, P = 22
  const max = Math.max(1, ...points.map((p) => p.value))
  const n = Math.max(1, points.length)
  const gap = 3
  const bw = (W - P * 2 - gap * (n - 1)) / n
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="stat-chart" role="img" aria-label="柱状趋势图">
      <line x1={P} x2={W - P} y1={H - 20} y2={H - 20} stroke="var(--separator)" strokeWidth="1" />
      {points.map((p, i) => {
        const h = (p.value / max) * (H - 40)
        return <rect key={i} x={P + i * (bw + gap)} y={H - 20 - h} width={bw} height={h} rx={2} fill={color} opacity={p.value === 0 ? 0.15 : 1}><title>{`${p.label}：${p.value}`}</title></rect>
      })}
      {points.every((p) => p.value === 0) && <text x={W / 2} y={H / 2} textAnchor="middle" fill="var(--text-tertiary)" fontSize="14">暂无数据</text>}
      <text x={P} y={H - 4} fontSize="11" fill="var(--text-tertiary)">{points[0]?.label ?? ''}</text>
      <text x={W - P} y={H - 4} fontSize="11" fill="var(--text-tertiary)" textAnchor="end">{points[points.length - 1]?.label ?? ''}</text>
    </svg>
  )
}

export function StatsPage({ onBack, go }: { onBack: () => void; go: (tab: Tab, arg?: string | null) => void }) {
  const [data, setData] = useState<StatsData | null>(null)
  const [range, setRange] = useState<7 | 30>(7)
  const [loading, setLoading] = useState(true)

  const reload = async () => { setLoading(true); const d = await loadStats(); setData(d); setLoading(false) }
  useEffect(() => { void reload() }, [])

  const days = useMemo(() => (data ? (range === 7 ? data.days7 : data.days30) : []), [data, range])
  if (!data) return <div className="page"><div className="card muted center">正在统计…</div></div>

  const answersSeries = days.map((d) => ({ label: d.label, value: d.answers }))
  const accuracySeries = (range === 7 ? data.days7 : data.days30).map((d) => ({ label: d.label, value: d.rate }))
  const wrongSeries = (range === 7 ? data.wrongTrend.slice(-7) : data.wrongTrend).map((w) => ({ label: w.label, value: w.count }))
  const pointsSeries = (range === 7 ? data.pointsCurve.slice(-7) : data.pointsCurve).map((p) => ({ label: p.label, value: p.total }))
  const answeredWeek = days.reduce((s, d) => s + d.answers, 0)
  const correctWeek = days.reduce((s, d) => s + d.correct, 0)
  const wrongWeek = days.reduce((s, d) => s + d.wrong, 0)
  const rateWeek = correctWeek + wrongWeek > 0 ? Math.round((correctWeek / (correctWeek + wrongWeek)) * 100) : null

  return (
    <div className="page stats-page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onBack}><ChevronLeft size={18} /> 返回</button>
      </div>
      <div className="page-header">
        <div><h1>学习数据</h1><p className="subtitle">全部数字来自你的真实答题、错题、签到与积分记录</p></div>
        <button className="icon-btn" onClick={reload} aria-label="刷新统计"><RefreshCw size={17} /></button>
      </div>

      <div className="seg-control" role="tablist" aria-label="时间范围">
        <button className={range === 7 ? 'active' : ''} onClick={() => setRange(7)}>近 7 天</button>
        <button className={range === 30 ? 'active' : ''} onClick={() => setRange(30)}>近 30 天</button>
      </div>

      <div className="stats-kpi">
        <div className="kpi"><div className="kpi-ic blue"><TrendingUp size={16} /></div><div className="kpi-v">{answeredWeek}</div><div className="kpi-l">近 {range} 天答题</div></div>
        <div className="kpi"><div className="kpi-ic green"><Target size={16} /></div><div className="kpi-v">{rateWeek === null ? '—' : rateWeek + '%'}</div><div className="kpi-l">近 {range} 天正确率</div></div>
        <div className="kpi"><div className="kpi-ic orange"><Flame size={16} /></div><div className="kpi-v">{data.streak}<span className="unit">天</span></div><div className="kpi-l">连续学习</div></div>
        <div className="kpi"><div className="kpi-ic purple"><BookOpen size={16} /></div><div className="kpi-v">{data.totalDays}<span className="unit">天</span></div><div className="kpi-l">累计学习天数</div></div>
      </div>

      <div className="card stat-block">
        <div className="stat-block-title"><BarChart3 size={15} /> 答题量趋势（近 {range} 天）</div>
        <LineChart points={answersSeries} color="var(--blue)" labelKey="每日答题数" />
      </div>

      <div className="card stat-block">
        <div className="stat-block-title"><Target size={15} /> 正确率变化（%）</div>
        <LineChart points={accuracySeries} color="var(--green)" labelKey="每日正确率" />
        <p className="permission-hint">只统计已判分的题；待核实的题不计入，没答题的日子显示为断点。</p>
      </div>

      <div className="card stat-block">
        <div className="stat-block-title"><BookOpen size={15} /> 错题变化（每日新增错题）</div>
        <BarChart points={wrongSeries} color="var(--red)" />
      </div>

      <div className="card stat-block">
        <div className="stat-block-title"><Coins size={15} /> 积分成长曲线（累计余额）</div>
        <LineChart points={pointsSeries} color="var(--orange)" labelKey="累计积分" highlight />
        <p className="permission-hint">包含签到、任务、打卡奖励与装扮兑换等所有积分流水。</p>
      </div>

      <div className="card stat-block">
        <div className="stat-block-title"><Target size={15} /> 今日复习完成率</div>
        <div className="review-rate-row">
          <div className="review-ring" style={{ background: `conic-gradient(var(--blue) ${(data.reviewToday.rate ?? 0) * 3.6}deg, var(--fill) 0deg)` }}>
            <div className="review-ring-in"><span>{data.reviewToday.rate === null ? '—' : data.reviewToday.rate + '%'}</span></div>
          </div>
          <div className="grow">
            <div className="review-rate-main">{data.reviewToday.done} / {data.reviewToday.due} 题</div>
            <div className="permission-hint">今日已复习 {data.reviewToday.done} 题 · 仍有 {Math.max(0, data.reviewToday.due - data.reviewToday.done)} 题未掌握</div>
            <button className="btn btn-primary btn-sm" style={{ marginTop: 8 }} onClick={() => go('wrong')}>去复习错题</button>
          </div>
        </div>
      </div>

      <div className="card stat-block">
        <div className="stat-block-title"><PawPrint size={15} /> 宠物成长记录</div>
        {data.pet ? (
          <div className="pet-growth">
            <div className="pet-growth-head"><span>当前：{data.pet.name}（{data.pet.stage}阶段）</span><span>累计经验 {data.pet.exp}</span></div>
            <div className="pet-stage-track">
              {[{ n: '幼崽', e: 0 }, { n: '少年', e: 60 }, { n: '青年', e: 180 }, { n: '成年', e: 400 }].map((s) => (
                <div key={s.n} className={`pet-stage-dot ${data.pet!.exp >= s.e ? 'on' : ''}`}>
                  <span className="dot" /><span className="nm">{s.n}</span><span className="ex">{s.e}</span>
                </div>
              ))}
            </div>
            <p className="permission-hint">经验达到门槛即自动进化；长时间不学习不会掉级或清空成长。</p>
          </div>
        ) : <div className="permission-hint">还没有宠物成长记录。</div>}
      </div>

      <div className="card stat-block">
        <div className="stat-block-title"><BookOpen size={15} /> 各课程掌握程度</div>
        {data.mastery.length === 0 ? <div className="permission-hint">还没有课程数据。</div> : (
          <div className="mastery-list">
            {data.mastery.map((c) => (
              <div key={c.id} className="mastery-item">
                <div className="mastery-top"><span className="name">{c.name}</span><b>{c.mastery}%</b></div>
                <div className="reward-progress"><div className="reward-progress-bar" style={{ width: `${c.mastery}%` }} /></div>
                <div className="mastery-sub">题库 {c.total} 题 · 已答对 {c.correctDistinct} 题 · 未掌握错题 {c.wrongOpen} 题</div>
              </div>
            ))}
          </div>
        )}
        <p className="permission-hint" style={{ marginTop: 8 }}>掌握度 = 曾答对的不同题目数 / 该课程题库总数。</p>
      </div>
      {loading && <p className="permission-hint center">刷新中…</p>}
    </div>
  )
}
