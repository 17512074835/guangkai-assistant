import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  CalendarCheck, Flame, Trophy, Star, Sparkles, ChevronRight, CheckCircle2, Circle, Gift, Crown, Lock,
} from 'lucide-react'
import {
  getRewardSummary, manualCheckIn, localDateStr, type RewardSummary, type RewardActionResult,
} from '../db/reward'
import {
  ACHIEVEMENTS, LEVELS, REWARD_DAILY_CAP, REWARD_RULES, STREAK_BONUSES, type RewardDay,
} from '../db/types'

function useRewardSummary(): RewardSummary | undefined {
  const today = localDateStr()
  return useLiveQuery(() => getRewardSummary(today), [today])
}

/** 月度打卡日历：按本地日期显示本月每天的打卡状态 */
function MonthCalendar({ days, month }: { days: RewardDay[]; month: string }) {
  const [year, mon] = month.split('-').map(Number)
  const first = new Date(year, mon - 1, 1)
  const daysInMonth = new Date(year, mon, 0).getDate()
  const startWeekday = first.getDay() // 0=周日
  const checked = new Set(days.filter((d) => d.checkedInAt).map((d) => d.date))
  const todayStr = localDateStr()
  const cells: (number | null)[] = []
  for (let i = 0; i < startWeekday; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)
  return (
    <div className="reward-cal">
      <div className="reward-cal-head">
        {['日', '一', '二', '三', '四', '五', '六'].map((w) => <span key={w}>{w}</span>)}
      </div>
      <div className="reward-cal-grid">
        {cells.map((d, i) => {
          if (d === null) return <span key={`e${i}`} className="reward-cal-cell empty" />
          const ds = `${year}-${String(mon).padStart(2, '0')}-${String(d).padStart(2, '0')}`
          const isChecked = checked.has(ds)
          const isToday = ds === todayStr
          const isFuture = ds > todayStr
          return (
            <span key={ds} className={`reward-cal-cell ${isChecked ? 'checked' : ''} ${isToday ? 'today' : ''} ${isFuture ? 'future' : ''}`} title={`${ds}${isChecked ? ' 已打卡' : ''}`}>
              {d}{isChecked && <i className="reward-cal-dot" />}
            </span>
          )
        })}
      </div>
    </div>
  )
}

/** 解锁成就动画/提示条（可复用于首页与奖励页） */
export function AchievementToast({ list, onClose }: { list: { id: string; title: string }[]; onClose: () => void }) {
  if (!list.length) return null
  return (
    <div className="ach-toast" role="status" aria-live="polite">
      <div className="ach-toast-head"><Trophy size={18} /> 解锁成就</div>
      {list.map((a) => (
        <div key={a.id} className="ach-toast-item"><Star size={14} fill="currentColor" /> {a.title}</div>
      ))}
      <button className="btn btn-primary btn-sm btn-block" onClick={onClose}>太棒了</button>
    </div>
  )
}

/** 首页打卡卡片：今日签到、积分、等级进度条、今日任务列表、成就入口 */
export function DailyRewardCard({ go }: { go: (tab: 'me' | 'rewards', courseId?: string | null, section?: string) => void }) {
  const summary = useRewardSummary()
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [unlocked, setUnlocked] = useState<RewardActionResult['unlocked']>([])

  if (!summary) return null

  const doCheckIn = async () => {
    if (busy) return
    setBusy(true); setMsg('')
    try {
      const r = await manualCheckIn()
      setMsg(r.message)
      if (r.unlocked.length) setUnlocked(r.unlocked)
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '签到失败')
    } finally {
      setBusy(false)
    }
  }

  const today = summary.day
  const tasks = [
    { id: 'checkin' as const, label: '每日签到', points: 5, done: summary.checkedInToday, progress: summary.checkedInToday ? 1 : 0, target: 1 },
    { id: 'answer10' as const, label: '完成 10 道有效答题', points: 5, done: !!today.claimed.answer10, progress: today.answerIds.length, target: 10 },
    { id: 'answer50' as const, label: '完成 50 道有效答题', points: 15, done: !!today.claimed.answer50, progress: today.answerIds.length, target: 50 },
    { id: 'review' as const, label: '完成全部复习任务', points: 10, done: !!today.claimed.review, progress: today.reviewedIds.length, target: 1 },
  ]

  return (
    <div className="card reward-card">
      <div className="reward-head">
        <div className="reward-level">
          <span className="reward-level-icon"><Crown size={20} /></span>
          <div>
            <div className="reward-level-name">{summary.level.name}</div>
            <div className="reward-level-sub">累计获得 {summary.totalEarned} 积分 · 余额 {summary.totalPoints}</div>
          </div>
        </div>
        <div className="reward-score">
          <div className="reward-score-num">{summary.totalPoints}</div>
          <div className="reward-score-label">总积分</div>
        </div>
      </div>

      <div className="reward-progress">
        <div className="reward-progress-bar" style={{ width: `${Math.round(summary.level.progress * 100)}%` }} />
      </div>
      <div className="reward-progress-text">
        {summary.level.nextName
          ? <>距离「{summary.level.nextName}」还差 <b>{summary.level.toNext}</b> 积分</>
          : <>已达到最高等级「{summary.level.name}」</>}
      </div>

      <div className="reward-today-row">
        <div className="reward-stat">
          <div className="reward-stat-v"><Flame size={16} /> {summary.streak}</div>
          <div className="reward-stat-l">连续签到（天）</div>
        </div>
        <div className="reward-stat">
          <div className="reward-stat-v"><CalendarCheck size={16} /> {summary.totalCheckins}</div>
          <div className="reward-stat-l">累计签到（天）</div>
        </div>
        <div className="reward-stat">
          <div className="reward-stat-v"><Sparkles size={16} /> {today.earned}/{summary.dailyCap}</div>
          <div className="reward-stat-l">今日获得积分</div>
        </div>
      </div>

      <div className="sheet-actions" style={{ marginTop: 10 }}>
        {summary.checkedInToday ? (
          <button className="btn btn-secondary btn-block" disabled>
            <CheckCircle2 size={17} /> 今日已打卡{summary.day.checkInSource === 'auto' ? '（有效答题自动完成）' : ''}
          </button>
        ) : (
          <button className="btn btn-primary btn-block" onClick={doCheckIn} disabled={busy}>
            <CalendarCheck size={17} /> {busy ? '签到中…' : '今日签到 +5 积分'}
          </button>
        )}
        <button className="btn btn-secondary btn-block" onClick={() => go('rewards')}>
          <Trophy size={17} /> 我的奖励 · 成就勋章入口
        </button>      </div>
      {msg && <div className="reward-msg" role="status">{msg}</div>}
      {summary.clockWarning && (
        <div className="form-error" style={{ marginTop: 8 }}>检测到设备时间比上次使用早，暂时不能签到或领取奖励。</div>
      )}

      <div className="section-title" style={{ margin: '14px 0 6px', fontSize: 13 }}>
        <span>今日任务</span>
        <span className="muted" style={{ fontSize: 12 }}>已完成 {tasks.filter((t) => t.done).length}/{tasks.length}</span>
      </div>
      <div className="reward-tasks">
        {tasks.map((t) => (
          <div key={t.id} className={`reward-task ${t.done ? 'done' : ''}`}>
            <span className="reward-task-check">{t.done ? <CheckCircle2 size={16} /> : <Circle size={16} />}</span>
            <div className="grow">
              <div className="reward-task-label">{t.label}</div>
              <div className="reward-task-sub">
                {t.id === 'review'
                  ? (today.reviewedIds.length > 0 ? '今日已复习错题，全部复习完成后自动发放' : '先完成错题复习（错题本全部掌握后达成）')
                  : `进度 ${Math.min(t.progress, t.target)}/${t.target}`}
              </div>
            </div>
            <span className="reward-task-pts">+{t.points}</span>
          </div>
        ))}
      </div>
      <div className="reward-rules-hint">
        连续签到 3 天 +10、7 天 +30、30 天 +100 积分；每日积分上限 {REWARD_DAILY_CAP} 分。完成有效答题会自动签到，同一题同一天只算一道有效答题。
      </div>

      {unlocked.length > 0 && <AchievementToast list={unlocked} onClose={() => setUnlocked([])} />}
    </div>
  )
}

/** 「我的奖励」独立页面：积分余额、获取明细、成就勋章墙、历史签到日历、等级信息 */
export function RewardsPage({ onBack }: { onBack: () => void }) {
  const summary = useRewardSummary()
  const [month, setMonth] = useState(localDateStr().slice(0, 7))
  const [onlyChecked, setOnlyChecked] = useState<RewardDay | null>(null)
  if (!summary) return <div className="page"><div className="card muted center">加载中…</div></div>
  const achieved = new Set(summary.achievements.map((a) => a.id))
  const monthDays = summary.days.filter((d) => d.date.startsWith(month))
  const checkedThisMonth = monthDays.filter((d) => d.checkedInAt).length

  const shiftMonth = (n: number) => {
    const [y, m] = month.split('-').map(Number)
    const d = new Date(y, m - 1 + n, 1)
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onBack}><ChevronRight size={18} style={{ transform: 'rotate(180deg)' }} /> 返回</button>
      </div>
      <div className="page-header">
        <div>
          <h1>我的奖励</h1>
          <p className="subtitle">积分余额 · 等级 · 成就勋章 · 历史签到</p>
        </div>
      </div>

      {/* 余额 + 等级 */}
      <div className="card reward-card">
        <div className="reward-head">
          <div className="reward-level">
            <span className="reward-level-icon"><Crown size={22} /></span>
            <div>
              <div className="reward-level-name">{summary.level.name}</div>
              <div className="reward-level-sub">累计获得 {summary.totalEarned} 积分</div>
            </div>
          </div>
          <div className="reward-score">
            <div className="reward-score-num">{summary.totalPoints}</div>
            <div className="reward-score-label">积分余额</div>
          </div>
        </div>
        <div className="reward-progress"><div className="reward-progress-bar" style={{ width: `${Math.round(summary.level.progress * 100)}%` }} /></div>
        <div className="reward-progress-text">
          {summary.level.nextName ? <>距离「{summary.level.nextName}」还差 <b>{summary.level.toNext}</b> 积分</> : '已满级'}
        </div>
        <div className="level-list">
          {LEVELS.map((l, i) => (
            <span key={l.name} className={`level-pill ${i <= summary.level.index ? 'reached' : ''}`}>{l.minPoints} · {l.name}</span>
          ))}
        </div>
      </div>

      {/* 历史签到日历 */}
      <div className="section-title">
        <span>签到日历</span>
        <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          <button className="link-btn" onClick={() => shiftMonth(-1)}>‹ 上月</button>
          <b>{month}</b>
          <button className="link-btn" onClick={() => shiftMonth(1)}>下月 ›</button>
        </span>
      </div>
      <div className="card">
        <div className="reward-cal-meta">
          <span>本月已签到 <b>{checkedThisMonth}</b> 天</span>
          <span>连续 <b>{summary.streak}</b> 天 · 最长连续 <b>{summary.bestStreak}</b> 天 · 累计 <b>{summary.totalCheckins}</b> 天</span>
        </div>
        <MonthCalendar days={summary.days} month={month} />
        <div className="reward-rules-hint" style={{ marginTop: 8 }}>
          连续签到奖励：{STREAK_BONUSES.map((b) => `${b.days} 天 +${b.points}`).join('、')} 积分；漏签后连续天数重新从 1 计算。
        </div>
        {monthDays.length > 0 && (
          <details style={{ marginTop: 8 }}>
            <summary style={{ cursor: 'pointer', color: 'var(--blue)', fontSize: 13, fontWeight: 600 }}>本月打卡记录明细（{monthDays.length} 天）</summary>
            <div className="verify-sources" style={{ marginTop: 8 }}>
              {monthDays.map((d) => (
                <div key={d.date} className="verify-source">
                  <div className="verify-source-head">
                    <span className={`chip ${d.checkedInAt ? 'green' : ''}`}>{d.checkedInAt ? (d.checkInSource === 'auto' ? '自动签到' : '手动签到') : '未签到'}</span>
                    <span className="chip">{d.date}</span>
                    <span className="chip blue">+{d.earned} 分</span>
                  </div>
                  <div className="verify-snippet">有效答题 {d.answerIds.length} 道 · 复习错题 {d.reviewedIds.length} 道</div>
                </div>
              ))}
            </div>
          </details>
        )}
        <button className="btn btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={() => setOnlyChecked(monthDays.find((d) => d.checkedInAt) ?? null)}>查看打卡说明</button>
      </div>

      {/* 等级信息 */}
      <div className="section-title">等级信息</div>
      <div className="list">
        {LEVELS.map((l, i) => {
          const reached = i <= summary.level.index
          return (
            <div key={l.name} className="list-row">
              <span className={`icon-badge ${reached ? 'orange' : ''}`}>{reached ? <Crown size={16} /> : <Lock size={15} />}</span>
              <div className="grow">
                <div className="title">{l.name}</div>
                <div className="sub">累计 {l.minPoints} 积分起</div>
              </div>
              {i === summary.level.index && <span className="chip orange">当前等级</span>}
            </div>
          )
        })}
      </div>

      {/* 成就勋章墙 */}
      <div className="section-title">
        <span>成就勋章墙</span>
        <span className="muted" style={{ fontSize: 12 }}>已解锁 {achieved.size}/{ACHIEVEMENTS.length}</span>
      </div>
      <div className="ach-grid">
        {ACHIEVEMENTS.map((a) => {
          const rec = summary.achievements.find((x) => x.id === a.id)
          return (
            <div key={a.id} className={`ach-item ${rec ? 'unlocked' : ''}`}>
              <div className="ach-medal">{rec ? <Trophy size={22} /> : <Lock size={20} />}</div>
              <div className="ach-title">{a.title}</div>
              <div className="ach-desc">{a.description}</div>
              {rec ? <div className="ach-date">{new Date(rec.unlockedAt).toLocaleDateString('zh-CN')} 解锁</div> : <div className="ach-date locked">未解锁</div>}
            </div>
          )
        })}
      </div>

      {/* 积分明细 */}
      <div className="section-title">积分获取明细（{summary.ledger.length} 条）</div>
      {summary.ledger.length === 0 ? (
        <div className="card muted center" style={{ padding: 16 }}>还没有积分记录。点首页「今日签到」开始积累吧。</div>
      ) : (
        <div className="list">
          {summary.ledger.map((e) => (
            <div key={e.id} className="list-row">
              <span className="icon-badge blue"><Gift size={16} /></span>
              <div className="grow">
                <div className="title">{e.note}</div>
                <div className="sub">{e.date} · {new Date(e.at).toLocaleTimeString('zh-CN')} · 余额 {e.balanceAfter}</div>
              </div>
              <div className={`reward-delta ${e.delta > 0 ? 'plus' : ''}`}>{e.delta > 0 ? `+${e.delta}` : e.delta}</div>
            </div>
          ))}
        </div>
      )}

      <div className="section-title">奖励规则</div>
      <div className="list">
        {REWARD_RULES.map((r) => (
          <div key={r.id} className="list-row">
            <span className="icon-badge purple"><Sparkles size={15} /></span>
            <div className="grow">
              <div className="title">{r.label} <span className="chip blue">+{r.points} 积分</span></div>
              <div className="sub">{r.description}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="card" style={{ marginTop: 10 }}>
        <div className="permission-hint" style={{ lineHeight: 1.7 }}>
          <b>防刷规则：</b>每项任务每天只发一次；同一道题同一天只算一道有效答题；所有积分变化都有明细记录；每日积分上限 {REWARD_DAILY_CAP} 分；签到/领取奖励按本地日期入库并带防重复与防时钟回拨保护。数据保存在本机 IndexedDB，可随「导出全部数据」备份并恢复。
        </div>
      </div>
      {onlyChecked && (
        <p className="permission-hint" style={{ marginTop: 8 }}>
          打卡记录：{onlyChecked.date} · {onlyChecked.checkInSource === 'auto' ? '完成有效答题自动打卡' : '手动签到'} · 当天有效答题 {onlyChecked.answerIds.length} 道
        </p>
      )}
    </div>
  )
}
