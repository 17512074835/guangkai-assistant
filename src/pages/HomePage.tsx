import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import {
  Plus, Sparkles, BookX, Upload, BookOpen, ChevronRight, TrendingUp, ListChecks,
} from 'lucide-react'
import type { Tab } from '../App'
import { DailyRewardCard } from '../components/Rewards'
import { Map as MapIcon } from 'lucide-react'

function startOfToday(): number {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function HomePage({ go }: { go: (tab: Tab, courseId?: string | null, section?: string) => void }) {
  const courses = useLiveQuery(() => db.courses.orderBy('createdAt').reverse().toArray(), [], [])
  const questions = useLiveQuery(() => db.questions.toArray(), [], [])
  const todayHistory = useLiveQuery(
    () => db.answerHistory.where('answeredAt').aboveOrEqual(startOfToday()).toArray(),
    [],
    [],
  )
  const wrongCount = useLiveQuery(
    () => db.wrongQuestions.filter((w) => !w.mastered).count(),
    [],
    0,
  )
  const recentRounds = useLiveQuery(() => db.rounds.orderBy('startedAt').reverse().limit(4).toArray(), [], [])
  const recentHistory = useLiveQuery(() => db.answerHistory.orderBy('answeredAt').reverse().limit(6).toArray(), [], [])

  const nameOf = (id: string) => courses?.find((c) => c.id === id)?.name ?? '已删除的课程'
  const qMap = useMemo(() => new Map((questions ?? []).map((q) => [q.id, q])), [questions])

  const qCountByCourse = useMemo(() => {
    const m = new Map<string, number>()
    for (const q of questions ?? []) m.set(q.courseId, (m.get(q.courseId) ?? 0) + 1)
    return m
  }, [questions])

  const todayTotal = (todayHistory ?? []).length
  const judged = (todayHistory ?? []).filter((a) => !a.pending)
  const todayCorrect = judged.filter((a) => a.isCorrect).length
  const todayRate = judged.length ? Math.round((todayCorrect / judged.length) * 100) : null

  return (
    <div className="page">
      <div className="hero">
        <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="广开智能答题助手" />
        <div>
          <div className="hero-title">广开智能答题助手</div>
          <div className="hero-sub">广东开放大学 · 课程与题库</div>
        </div>
      </div>

      <DailyRewardCard go={go} />

      <button className="adv-home-entry" onClick={() => go('adventure', 'home')}>
        <span className="adv-home-emoji">🏰</span>
        <span className="grow">
          <div className="adv-home-title">冒险乐园</div>
          <div className="adv-home-sub">宠物成长 · 每日宝箱 · 挑战赛 · 知识地图 · AI 伙伴</div>
        </span>
        <ChevronRight size={18} className="chevron" />
      </button>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-top">
            <span>我的课程</span>
            <BookOpen size={16} />
          </div>
          <div className="stat-value">
            {courses?.length ?? 0}
            <span className="stat-unit">门</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>题库总题数</span>
            <BookOpen size={16} />
          </div>
          <div className="stat-value">
            {questions?.length ?? 0}
            <span className="stat-unit">题</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>今日刷题</span>
            <TrendingUp size={16} />
          </div>
          <div className="stat-value">
            {todayTotal}
            <span className="stat-unit">题</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span>今日正确率</span>
            <TrendingUp size={16} />
          </div>
          <div className="stat-value">
            {todayRate === null ? '—' : todayRate}
            {todayRate !== null && <span className="stat-unit">%</span>}
          </div>
        </div>
      </div>

      <div className="section-title">快速开始</div>
      <div className="quick-actions">
        <button className="quick-action" onClick={() => go('adventure', 'home')}>
          <span className="icon-badge purple"><MapIcon size={19} /></span>
          <div>
            <div className="qa-label">冒险乐园</div>
            <div className="qa-sub">宠物 · 宝箱 · 挑战赛 · 知识地图</div>
          </div>
        </button>
        <button className="quick-action" onClick={() => go('answer')}>
          <span className="icon-badge blue">
            <Sparkles size={19} />
          </span>
          <div>
            <div className="qa-label">开始刷题</div>
            <div className="qa-sub">随机抽 50 题 · 即时判分</div>
          </div>
        </button>
        <button className="quick-action" onClick={() => go('exam')}>
          <span className="icon-badge orange">
            <ListChecks size={19} />
          </span>
          <div>
            <div className="qa-label">模拟考试</div>
            <div className="qa-sub">限时 50 题 · 交卷统一判分</div>
          </div>
        </button>
        <button className="quick-action" onClick={() => go('courses')}>
          <span className="icon-badge green">
            <Plus size={19} />
          </span>
          <div>
            <div className="qa-label">添加课程</div>
            <div className="qa-sub">每门课独立题库与错题本</div>
          </div>
        </button>
        <button className="quick-action" onClick={() => go('wrong')}>
          <span className="icon-badge red">
            <BookX size={19} />
          </span>
          <div>
            <div className="qa-label">错题本</div>
            <div className="qa-sub">{wrongCount ?? 0} 题待复习</div>
          </div>
        </button>
        <button className="quick-action" onClick={() => go('me')}>
          <span className="icon-badge orange">
            <Upload size={19} />
          </span>
          <div>
            <div className="qa-label">备份与恢复</div>
            <div className="qa-sub">导出 / 导入 JSON</div>
          </div>
        </button>
      </div>

      <div className="section-title">
        <span>我的课程</span>
        {(courses?.length ?? 0) > 0 && (
          <button className="link-btn" onClick={() => go('courses')}>
            全部
          </button>
        )}
      </div>

      {courses?.length === 0 ? (
        <div className="list">
          <div className="empty" style={{ padding: '28px 20px' }}>
            <h3>还没有课程</h3>
            <p>先添加一门课程，题库、错题和答题记录都会按课程独立保存。</p>
            <button className="btn btn-primary" onClick={() => go('courses')}>
              <Plus size={17} />
              去添加课程
            </button>
          </div>
        </div>
      ) : (
        <div className="list">
          {(courses ?? []).slice(0, 4).map((c) => (
            <button key={c.id} className="list-row" onClick={() => go('courses', c.id)}>
              <span className="icon-badge blue">
                <BookOpen size={18} />
              </span>
              <div className="grow">
                <div className="title">{c.name}</div>
                <div className="sub">{qCountByCourse.get(c.id) ?? 0} 道题 · {c.description || '未填写课程描述'}</div>
              </div>
              <ChevronRight size={18} className="chevron" />
            </button>
          ))}
        </div>
      )}

      <div className="section-title">最近刷题记录</div>
      {(recentRounds?.length ?? 0) === 0 && (recentHistory?.length ?? 0) === 0 ? (
        <div className="list">
          <div className="list-row">
            <div className="grow">
              <div className="title">还没有刷题记录</div>
              <div className="sub">选一门课程开始第一次刷题吧</div>
            </div>
            <button className="link-btn" onClick={() => go('answer')}>去刷题</button>
          </div>
        </div>
      ) : (
        <div className="list">
          {(recentRounds ?? []).map((r) => (
            <button key={r.id} className="list-row" onClick={() => go('me')}>
              <span className="icon-badge purple">
                <TrendingUp size={17} />
              </span>
              <div className="grow">
                <div className="title">{nameOf(r.courseId)} · {r.mode === 'wrong' ? '错题练习' : '随机刷题'}</div>
                <div className="sub">{new Date(r.startedAt).toLocaleString('zh-CN')} · {r.questionIds.length} 题 · {r.status === 'finished' ? '已完成' : '进行中'}</div>
              </div>
              <ChevronRight size={18} className="chevron" />
            </button>
          ))}
          {(recentRounds?.length ?? 0) === 0 && (recentHistory ?? []).slice(0, 4).map((a) => (
            <div key={a.id} className="list-row">
              <span className="icon-badge purple">
                <TrendingUp size={17} />
              </span>
              <div className="grow">
                <div className="title">{(qMap.get(a.questionId)?.content ?? '').slice(0, 40) || '（题目已删除）'}</div>
                <div className="sub">{nameOf(a.courseId)} · {a.pending ? '答案待核实' : a.isCorrect ? '答对' : '答错'} · {new Date(a.answeredAt).toLocaleString('zh-CN')}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
