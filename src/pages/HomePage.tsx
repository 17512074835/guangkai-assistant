import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Sparkles, BookX, ChevronRight, TrendingUp, ListChecks, Settings, Map as MapIcon, Search, BarChart3, Target, Flame, Play, Hand,
} from 'lucide-react'
import { db } from '../db'
import type { Tab } from '../App'
import { getRewardSummary, localDateStr, type RewardSummary } from '../db/reward'
import { getPetView, getChestStatus, getChallengeStatus, getDressProfile } from '../db/adventure'
import type { PetView } from '../db/adventure'
import type { Prefs } from '../lib/prefs'
import { APP_VERSION } from '../version'
import { QUICK_ACTIONS } from '../lib/nav'
import { PetFigure } from '../components/PetArt'
import { listRecentVisits, getQuickActions } from '../db/appdata'
import { navigate } from '../lib/router'
import { titleDisplayName, frameClassOf } from '../lib/dressNames'

function startOfToday(): number {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

interface HomeProps {
  go: (tab: Tab, courseId?: any, section?: string) => void
  prefs: Prefs
  notify: (m: string) => void
}

/** 首页 v1.0：首屏 = 头像/等级/积分 + 今日目标进度 + 待复习/连续天数/宠物 + 4 个主操作入口 */
export function HomePage({ go, prefs, notify }: HomeProps) {
  const today = localDateStr()
  const [summary, setSummary] = useState<RewardSummary | null>(null)
  const [pet, setPet] = useState<PetView | null>(null)
  const [dress, setDress] = useState<Awaited<ReturnType<typeof getDressProfile>> | null>(null)
  const [chest, setChest] = useState<Awaited<ReturnType<typeof getChestStatus>> | null>(null)
  const [challenge, setChallenge] = useState<Awaited<ReturnType<typeof getChallengeStatus>> | null>(null)
  const [busy, setBusy] = useState(false)
  const [quickIds, setQuickIds] = useState<string[]>(['practice', 'wrong', 'review', 'exam'])
  const [recents, setRecents] = useState<{ path: string; title: string; at: number; params?: any }[]>([])
  const [unread, setUnread] = useState(0)
  useEffect(() => {
    void getQuickActions().then(setQuickIds)
    void listRecentVisits().then((l) => setRecents(l.slice(1, 6)))
    void import('../db/appdata').then((m) => m.unreadMessageCount()).then(setUnread)
    const onVisited = () => { void listRecentVisits().then((l) => setRecents(l.slice(1, 6))); void import('../db/appdata').then((m) => m.unreadMessageCount()).then(setUnread) }
    window.addEventListener('gk-visited', onVisited)
    return () => window.removeEventListener('gk-visited', onVisited)
  }, [])

  const courses = useLiveQuery(() => db.courses.orderBy('createdAt').reverse().toArray(), [], [])
  const questions = useLiveQuery(() => db.questions.toArray(), [], [])
  const todayHistory = useLiveQuery(
    () => db.answerHistory.where('answeredAt').aboveOrEqual(startOfToday()).toArray(), [], [],
  )
  const wrongCount = useLiveQuery(() => db.wrongQuestions.filter((w) => !w.mastered).count(), [], 0)
  const totalQ = useLiveQuery(() => db.questions.count(), [], 0)
  const recentRounds = useLiveQuery(() => db.rounds.orderBy('startedAt').reverse().limit(3).toArray(), [], [])
  const recentHistory = useLiveQuery(() => db.answerHistory.orderBy('answeredAt').reverse().limit(4).toArray(), [], [])

  const reload = async () => {
    const [sum, pv, dr, ch, cg] = await Promise.all([
      getRewardSummary(today), getPetView(), getDressProfile(), getChestStatus(today), getChallengeStatus(today),
    ])
    setSummary(sum); setPet(pv); setDress(dr); setChest(ch); setChallenge(cg)
  }
  useEffect(() => { void reload() }, [today])

  const nameOf = (id: string) => courses?.find((c) => c.id === id)?.name ?? '已删除的课程'
  const qMap = useMemo(() => new Map((questions ?? []).map((q) => [q.id, q])), [questions])
  const qCountByCourse = useMemo(() => {
    const m = new Map<string, number>()
    for (const q of questions ?? []) m.set(q.courseId, (m.get(q.courseId) ?? 0) + 1)
    return m
  }, [questions])

  const judged = (todayHistory ?? []).filter((a) => !a.pending)
  const todayCorrect = judged.filter((a) => a.isCorrect).length
  const todayRate = judged.length ? Math.round((todayCorrect / judged.length) * 100) : null
  const streak = summary?.streak ?? 0
  const checkedIn = !!summary?.checkedInToday

  // 学习目标：今天的有效答题（不同题）目标 10 道；同时展示签到/复习进度
  const todayUnique = summary?.day.answerIds.length ?? 0
  const goal = 10
  const goalProgress = Math.min(1, todayUnique / goal)
  const reviewedToday = summary?.day.reviewedIds.length ?? 0

  const avatar = (() => { try { return localStorage.getItem('gk-avatar') || '🎓' } catch { return '🎓' } })()
  const titleName = dress ? titleDisplayName(dress.title, '萌新学者') : '萌新学者'

  const checkIn = async () => {
    if (busy) return
    setBusy(true)
    try {
      const { manualCheckIn } = await import('../db/reward')
      const r = await manualCheckIn()
      notify(r.message || (r.ok ? '签到成功' : '今天已经签到过了'))
      await reload()
    } catch (e) { notify(e instanceof Error ? e.message : '签到失败') } finally { setBusy(false) }
  }

  // v1.4.0：首页入口直达——开始刷题直接用记住的课程或第一门有题的课程开一轮，不再停在选课页
  const startPractice = () => {
    let remembered: string | null = null
    try { remembered = sessionStorage.getItem('gk-last-course') } catch { remembered = null }
    const valid = (id: string | null | undefined) => !!id && (courses ?? []).some((c) => c.id === id) && (qCountByCourse.get(id!) ?? 0) > 0
    const pick = valid(remembered) ? remembered! : (courses ?? []).find((c) => (qCountByCourse.get(c.id) ?? 0) > 0)?.id
    if (pick) navigate('learn/practice', { courseId: pick, auto: '1' })
    else navigate('learn/practice')
  }
  // 常用功能入口直达：刷题直接开轮、复习/薄弱/考试进入时带课程，避免落在选择页
  const openQuick = (a: { id: string; path: string }) => {
    if (a.id === 'practice') { startPractice(); return }
    if (a.id === 'search') { navigate('search'); return }
    if (a.path === 'grow/weak' || a.path === 'learn/exam') {
      let remembered: string | null = null
      try { remembered = sessionStorage.getItem('gk-last-course') } catch { remembered = null }
      const valid = !!remembered && (courses ?? []).some((c) => c.id === remembered)
      if (valid) { navigate(a.path, { courseId: remembered! }); return }
    }
    navigate(a.path)
  }

  const layout = prefs.homeLayout
  const petOn = prefs.petEnabled

  return (
    <div className={`page home-v2 layout-${layout}`}>
      {/* ---------- 顶部：品牌 Logo + 应用名 + 消息/积分/设置 ---------- */}
      <div className="home-top home-brandbar">
        <button className="home-brand" onClick={() => go('me')} aria-label="广开智能答题助手 · 进入我的">
          <img className="home-brand-logo" src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" width={34} height={34} />
          <span className="home-brand-text">
            <span className="home-brand-name">广开智能答题助手</span>
            <span className="home-brand-sub">{titleName || '学习者'} · {summary?.level.name ?? '学习新手'} Lv.{((summary?.level.index ?? 0) + 1)}</span>
          </span>
        </button>
        <div className="home-top-right">
          <button className="icon-btn home-msg-btn" onClick={() => navigate('me/messages')} aria-label="消息中心" title="消息中心">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 01-3.4 0"/></svg>
            {unread > 0 && <span className="msg-badge">{unread > 99 ? '99+' : unread}</span>}
          </button>
          <button className="home-user-mini" onClick={() => go('me')} aria-label="我的头像与资料" title={titleName || '学习者'}>
            <span className={`home-avatar home-avatar-sm ${frameClassOf(dress?.avatarFrame)}`}>{avatar}</span>
          </button>
          <button className="home-coins" onClick={() => go('rewards')} title="积分与奖励">
            <span className="coin">✦</span>
            <span className="home-coins-num">{summary?.totalPoints ?? 0}</span>
          </button>
          <button className="icon-btn" onClick={() => go('settings')} aria-label="设置"><Settings size={19} /></button>
        </div>
      </div>

      {/* ---------- 核心：今日学习目标 ---------- */}
      <section className="home-focus">
        <div className="home-focus-head">
          <div>
            <div className="home-focus-kicker">今日学习目标</div>
            <div className="home-focus-title">
              {todayUnique >= goal ? '今天的 10 题目标完成了' : todayUnique > 0 ? `再答 ${goal - todayUnique} 题就达标` : '今天还没开始，先来 10 题？'}
            </div>
          </div>
          <button className="home-go-btn" onClick={() => startPractice()}>
            <Play size={16} fill="currentColor" /> 开始刷题
          </button>
        </div>
        <div className="home-goal-bar"><div className="home-goal-fill" style={{ width: `${Math.round(goalProgress * 100)}%` }} /></div>
        <div className="home-goal-meta">
          <span>有效答题 <b>{todayUnique}</b>/{goal}</span>
          <span>今日正确率 <b>{todayRate === null ? '—' : todayRate + '%'}</b></span>
          <span>今日积分 <b>{summary?.day.earned ?? 0}</b>/100</span>
        </div>
      </section>

      {/* ---------- 三个状态胶囊 ---------- */}
      <div className="home-status">
        <button className="home-status-item" onClick={() => go('wrong')}>
          <span className="hs-ic orange"><BookX size={17} /></span>
          <span className="hs-num">{wrongCount ?? 0}</span>
          <span className="hs-label">待复习</span>
        </button>
        <button className="home-status-item" onClick={() => go('stats')}>
          <span className="hs-ic red"><Flame size={17} /></span>
          <span className="hs-num">{streak}<i> 天</i></span>
          <span className="hs-label">连续学习</span>
        </button>
        <button className="home-status-item" onClick={() => go('stats')}>
          <span className="hs-ic blue"><Target size={17} /></span>
          <span className="hs-num">{summary?.totalCheckins ?? 0}<i> 天</i></span>
          <span className="hs-label">累计签到</span>
        </button>
      </div>

      {/* ---------- 主操作：开始刷题 / 今日复习 / 模拟考试 / 错题本 ---------- */}
      <div className="home-main-actions">
        <button className="home-action primary" onClick={() => startPractice()}>
          <span className="ha-ic"><Sparkles size={20} /></span>
          <span className="ha-text"><b>开始刷题</b><small>随机 50 题 · 即时判分</small></span>
          <ChevronRight size={18} className="ha-chev" />
        </button>
        <div className="home-action-grid">
          <button className="home-action small" onClick={() => go('wrong')}>
            <span className="ha-ic orange"><Hand size={19} /></span>
            <span className="ha-text"><b>今日复习</b><small>{wrongCount ? `${wrongCount} 题待复习` : '错题已清空'}</small></span>
          </button>
          <button className="home-action small" onClick={() => go('exam')}>
            <span className="ha-ic purple"><ListChecks size={19} /></span>
            <span className="ha-text"><b>模拟考试</b><small>限时 50 题 · 统一判分</small></span>
          </button>
          <button className="home-action small" onClick={() => go('wrong')}>
            <span className="ha-ic red"><BookX size={19} /></span>
            <span className="ha-text"><b>错题本</b><small>{wrongCount ?? 0} 题未掌握</small></span>
          </button>
          <button className="home-action small" onClick={() => navigate('learn/search')}>
            <span className="ha-ic blue"><Search size={19} /></span>
            <span className="ha-text"><b>题目搜索</b><small>{totalQ ?? 0} 题里找题</small></span>
          </button>
        </div>
      </div>

      {/* ---------- 常用功能（可自定义） ---------- */}
      <section className="home-quick">
        <div className="home-sec-head">
          <b>常用功能</b>
          <button className="link-btn" onClick={() => navigate('me/appearance')}>自定义</button>
        </div>
        <div className="home-quick-grid">
          {QUICK_ACTIONS.filter((a) => quickIds.includes(a.id)).map((a) => (
            <button key={a.id} className="home-quick-item" onClick={() => openQuick(a)}>
              <span className="home-quick-label">{a.label}</span>
              <span className="home-quick-desc">{a.desc}</span>
            </button>
          ))}
          {QUICK_ACTIONS.filter((a) => !quickIds.includes(a.id)).slice(0, 1).map((a) => (
            <button key={a.id} className="home-quick-item more" onClick={() => navigate('search')}>
              <span className="home-quick-label">更多</span>
              <span className="home-quick-desc">全局搜索全部功能</span>
            </button>
          ))}
        </div>
      </section>

      {recents.length > 0 && (
        <section className="home-recent-visits">
          <div className="home-sec-head">
            <b>最近访问</b>
            <button className="link-btn" onClick={() => navigate('me/recents')}>全部</button>
          </div>
          <div className="home-recent-visit-list">
            {recents.map((r, i) => (
              <button key={i} className="home-visit-chip" onClick={() => navigate(r.path, r.params ?? {})}>{r.title}</button>
            ))}
          </div>
        </section>
      )}

      {/* ---------- 宠物 & 签到（均衡/游戏布局显示大卡；专注布局收成一行） ---------- */}
      {petOn && pet && layout !== 'focus' && (
        <section className={`home-pet ${pet.mood === 'miss-you' ? 'miss' : ''}`}>
          <button className={`home-pet-main ${prefs.animations ? 'bob' : ''}`} onClick={() => go('adventure', 'pet')}>
            <span className="home-pet-emoji"><PetFigure artSpecies={pet.artSpecies} species={pet.pet.species} stage={pet.stage.stage} skin={pet.pet.skin} customArt={pet.customArt} action={pet.mood === 'happy' ? 'happy' : 'idle'} size={62} still={!prefs.animations} /></span>
            <span className="home-pet-meta">
              <span className="home-pet-name">{pet.pet.name} <i className={`chip stage-${pet.stage.stage}`}>{pet.stage.name}</i></span>
              <span className="home-pet-mood">{pet.moodText}</span>
              <span className="home-pet-exp"><span className="home-pet-exp-fill" style={{ width: `${Math.round(pet.stage.progress * 100)}%` }} /></span>
              <span className="home-pet-exp-text">{pet.stage.next ? `经验 ${pet.pet.exp}/${pet.stage.next.minExp} · 还差 ${pet.stage.next.minExp - pet.pet.exp} 进化「${pet.stage.next.name}」` : `经验 ${pet.pet.exp} · 已成年`}</span>
            </span>
            <ChevronRight size={18} className="ha-chev" />
          </button>
          <button className="home-pet-go" onClick={() => go('adventure', 'home')}>
            <MapIcon size={15} /> 冒险乐园
          </button>
        </section>
      )}
      {(!petOn || layout === 'focus') && (
        <button className="home-adventure-row" onClick={() => go('adventure', 'home')}>
          <span className="home-adventure-emoji">🏰</span>
          <span className="grow">
            <b>冒险乐园</b>
            <small>{pet ? `${pet.pet.name} ${pet.stage.name} · 宝箱 ${chest?.claimed ? '已开' : chest?.available ? '可开' : '未解锁'} · 挑战 ${challenge?.claimed ? '已完成' : '待挑战'}` : '宠物 · 宝箱 · 挑战赛 · 知识地图'}</small>
          </span>
          <ChevronRight size={18} className="chevron" />
        </button>
      )}

      {/* ---------- 签到 & 宝箱 两小块 ---------- */}
      {layout !== 'focus' && (
        <div className="home-duo">
          <button className={`home-tile ${checkedIn ? 'done' : ''}`} onClick={() => (checkedIn ? undefined : checkIn())} disabled={busy || checkedIn}>
            <span className="home-tile-ic">{checkedIn ? '✓' : '📅'}</span>
            <span className="home-tile-title">{checkedIn ? '今日已签到' : '今日签到'}</span>
            <span className="home-tile-sub">{checkedIn ? `连续 ${streak} 天` : '领 +5 积分'}</span>
          </button>
          <button className={`home-tile ${chest?.claimed ? 'done' : chest?.available ? 'ready' : ''}`} onClick={() => navigate('adventure/chest')}>
            <span className="home-tile-ic">🎁</span>
            <span className="home-tile-title">{chest?.claimed ? '今日已开箱' : chest?.available ? '宝箱可开' : '每日宝箱'}</span>
            <span className="home-tile-sub">{chest?.claimed ? chest.record?.reward.name ?? '' : `有效答题 ${chest?.progressAnswers ?? 0}/10`}</span>
          </button>
        </div>
      )}

      {/* ---------- 今日任务（来自真实奖励系统） ---------- */}
      {summary && (
        <section className="card home-tasks">
          <div className="home-sec-head">
            <b>今日任务</b>
            <span className="home-sec-sub">{Object.keys(summary.day.claimed ?? {}).length}/4 已完成</span>
          </div>
          {[
            { id: 'checkin', label: '每日签到', pts: 5, done: checkedIn, prog: checkedIn ? 1 : 0, goal: 1 },
            { id: 'answer10', label: '完成 10 道有效答题', pts: 5, done: !!summary.day.claimed.answer10, prog: todayUnique, goal: 10 },
            { id: 'answer50', label: '完成 50 道有效答题', pts: 15, done: !!summary.day.claimed.answer50, prog: todayUnique, goal: 50 },
            { id: 'review', label: '完成全部复习任务', pts: 10, done: !!summary.day.claimed.review, prog: reviewedToday, goal: Math.max(1, reviewedToday + (wrongCount ?? 0)) },
          ].map((t) => (
            <div key={t.id} className={`home-task ${t.done ? 'done' : ''}`}>
              <span className={`home-task-check ${t.done ? 'on' : ''}`}>{t.done ? '✓' : ''}</span>
              <span className="home-task-label">{t.label}</span>
              <span className="home-task-prog">{Math.min(t.prog, t.goal)}/{t.goal}</span>
              <span className="home-task-pts">+{t.pts}</span>
              {!t.done && (t.id === 'checkin' ? (
                <button className="home-task-go" onClick={checkIn} disabled={busy}>签到</button>
              ) : (
                <button className="home-task-go" onClick={() => (t.id === 'review' ? go('wrong') : startPractice())}>去完成</button>
              ))}
            </div>
          ))}
        </section>
      )}

      {/* ---------- 最近学习记录 ---------- */}
      <section className="home-recent">
        <div className="home-sec-head">
          <b>最近学习</b>
          <button className="link-btn" onClick={() => go('stats')}>学习数据 <BarChart3 size={13} /></button>
        </div>
        {(todayHistory ?? []).length === 0 && (recentHistory ?? []).length === 0 ? (
          <button className="home-empty" onClick={() => startPractice()}>
            <span className="home-empty-ic"><TrendingUp size={20} /></span>
            <span><b>还没有学习记录</b><small>选一门课程开始第一轮刷题，记录会自动保存在本机</small></span>
          </button>
        ) : (
          <div className="home-recent-list">
            {(recentRounds?.length ? recentRounds : []).slice(0, 3).map((r) => (
              <button key={r.id} className="home-recent-row" onClick={() => go('answer', r.courseId)}>
                <span className="hr-dot" />
                <span className="grow"><b>{nameOf(r.courseId)}</b><small>{r.mode === 'wrong' ? '错题练习' : '随机刷题'} · {r.questionIds.length} 题 · {r.status === 'finished' ? '已完成' : '进行中'}</small></span>
                <span className="hr-time">{new Date(r.startedAt).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}</span>
              </button>
            ))}
            {!(recentRounds?.length) && (recentHistory ?? []).slice(0, 4).map((a) => (
              <div key={a.id} className="home-recent-row">
                <span className={`hr-dot ${a.pending ? 'pending' : a.isCorrect ? 'ok' : 'bad'}`} />
                <span className="grow"><b>{(qMap.get(a.questionId)?.content ?? '').slice(0, 26) || '（题目已删除）'}</b><small>{nameOf(a.courseId)} · {a.pending ? '待核实' : a.isCorrect ? '答对' : '答错'}</small></span>
                <span className="hr-time">{new Date(a.answeredAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ---------- 课程入口 ---------- */}
      <section className="home-courses">
        <div className="home-sec-head">
          <b>我的课程</b>
          <button className="link-btn" onClick={() => go('courses')}>全部 {courses?.length ?? 0} 门</button>
        </div>
        <div className="home-course-row">
          {(courses ?? []).slice(0, 6).map((c) => (
            <button key={c.id} className="home-course-chip" onClick={() => go('courses', c.id)}>
              <span className="hc-name">{c.name}</span>
              <span className="hc-count">{qCountByCourse.get(c.id) ?? 0} 题</span>
            </button>
          ))}
        </div>
      </section>

      <div className="home-footer-note">
        v{APP_VERSION} · 数据只保存在本机 · <button className="link-btn" onClick={() => go('adventure', 'report')}>年度报告</button>
      </div>
    </div>
  )
}
