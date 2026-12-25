/** 学习冒险乐园（v0.9.0）：冒险地图、勋章收藏册、装扮、AI 学习伙伴、年度报告 */
import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ChevronRight, Lock, Swords, Trophy, Sparkles, Star, Send, Heart, Image as ImageIcon,
  RefreshCw, MessageCircle,
} from 'lucide-react'
import { db } from '../db'
import {
  getCourseMap, levelQuestions, getMedalBook, setShowcaseMedals, getDressCatalog, getDressProfile,
  equipDress, buyDressItem, getAiPartner, updateAiPartner, chatWithAi, clearAiMessages, buildYearReport, renderReportImage,
  PET_SKINS, RARITY_LABELS, DRESS_SLOT_LABELS, AI_ROLE_LABELS,
} from '../db/adventure'
import type { MapLevelState, DressSlot, AiRole, YearReport } from '../db/adventure-types'
import type { AiContext } from '../db/adventure'
import { PetFigure } from '../components/PetArt'
import { titleDisplayName, dressBgClass } from '../lib/dressNames'
import { saveNativeBase64, splitDataUrl, isNativeApp } from '../lib/nativeApp'

// ================= 冒险地图 =================

export function AdventureMapPage({ courseId, onBack, onPractice }: { courseId: string; onBack: () => void; onPractice: (courseId: string, levelKey: string) => void }) {
  const [map, setMap] = useState<Awaited<ReturnType<typeof getCourseMap>> | null>(null)
  const [levels, setLevels] = useState<MapLevelState[]>([])
  const [loading, setLoading] = useState(true)
  const course = useLiveQuery(() => db.courses.get(courseId), [courseId])

  const reload = async () => {
    setLoading(true)
    const m = await getCourseMap(courseId)
    // 额外算出 hard/final/wrong（通过 levelQuestions 拿题，再从历史算进度）
    const extraKeys = ['wrong', 'hard', 'final'] as const
    const extra: MapLevelState[] = []
    const history = await db.answerHistory.where('courseId').equals(courseId).toArray()
    const everCorrect = new Set(history.filter((a) => !a.pending && a.isCorrect).map((a) => a.questionId))
    const answered = new Set(history.filter((a) => !a.pending).map((a) => a.questionId))
    for (const k of extraKeys) {
      const ids = await levelQuestions(courseId, k)
      if (!ids.length) continue
      const correctIds = ids.filter((id) => everCorrect.has(id))
      const required = k === 'final' ? Math.max(1, Math.ceil(ids.length * 0.8)) : Math.max(1, Math.ceil(ids.length * 0.6))
      const completed = correctIds.length >= required
      const unlocked = k === 'wrong' ? true : k === 'hard' ? m.levels.some((l) => l.completed) : m.levels.length > 0 && m.levels.every((l) => l.completed)
      extra.push({
        key: k, kind: k, title: k === 'wrong' ? '错题挑战' : k === 'hard' ? '困难关' : '最终挑战', knowledgePoint: k === 'wrong' ? '错题' : k === 'hard' ? '综合难题' : '综合',
        questionIds: ids, correctIds, answeredIds: ids.filter((id) => answered.has(id)), total: ids.length, correct: correctIds.length,
        answered: ids.filter((id) => answered.has(id)).length, progress: ids.length ? correctIds.length / ids.length : 0, requiredCorrect: required,
        unlocked, completed, unlockHint: k === 'wrong' ? '错题本中的错题会出现在这里' : k === 'hard' ? '完成任意一个普通关卡后解锁，需答对 60%' : '完成本课程全部普通关卡后解锁，需答对 80%',
      })
    }
    setMap(m); setLevels([...m.levels, ...extra]); setLoading(false)
  }
  useEffect(() => { void reload() }, [courseId])

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onBack}><ChevronRight size={18} style={{ transform: 'rotate(180deg)' }} /> 返回冒险乐园</button>
      </div>
      <div className="page-header">
        <div><h1>知识冒险地图</h1><p className="subtitle">{course?.name ?? '课程'} · 每个知识点一个关卡，进度实时来自你的答题记录</p></div>
      </div>

      {loading || !map ? <div className="card muted center">加载地图…</div> : (
        <>
          <div className="adv-map-summary">
            <div className="adv-map-node head"><span>🚩</span><div>普通关卡进度 {map.normalCompleted}/{map.normalTotal}</div></div>
            {levels.map((l, i) => (
              <div key={l.key} className={`adv-map-node ${l.completed ? 'done' : l.unlocked ? '' : 'locked'} kind-${l.kind}`}>
                <span className="adv-map-icon">{l.kind === 'final' ? '👑' : l.kind === 'hard' ? '💪' : l.kind === 'wrong' ? '🎯' : l.completed ? '✅' : l.unlocked ? '⚔️' : '🔒'}</span>
                <div className="adv-map-info">
                  <div className="adv-map-title">
                    {l.title}
                    <span className={`chip ${l.kind === 'final' ? 'red' : l.kind === 'hard' ? 'orange' : l.kind === 'wrong' ? 'purple' : 'green'}`}>{l.kind === 'final' ? '最终挑战' : l.kind === 'hard' ? '困难关' : l.kind === 'wrong' ? '错题挑战' : '普通关卡'}</span>
                  </div>
                  <div className="adv-map-sub">{l.total} 题 · 已答对 {l.correct} 题 · 通关要求 ≥{l.requiredCorrect} 题</div>
                  <div className="reward-progress" style={{ marginTop: 4 }}><div className="reward-progress-bar" style={{ width: `${Math.round(Math.min(1, l.progress) * 100)}%` }} /></div>
                  {!l.unlocked && <div className="adv-map-hint"><Lock size={13} /> {l.unlockHint}</div>}
                </div>
                <button className="btn btn-primary btn-sm" disabled={!l.unlocked} onClick={() => onPractice(courseId, l.key)}>
                  {l.unlocked ? (l.completed ? '再挑战' : '开始') : <Lock size={13} />}
                </button>
                {i === 0 && <span className="adv-map-start" />}
              </div>
            ))}
            {map.uncategorized.questionIds.length > 0 && (
              <div className="adv-map-node uncategorized">
                <span className="adv-map-icon">🧩</span>
                <div className="adv-map-info">
                  <div className="adv-map-title">待分类区域</div>
                  <div className="adv-map-sub">{map.uncategorized.questionIds.length} 道暂未归类的题 · 已答对 {map.uncategorized.correctIds.length} 道</div>
                  <div className="adv-map-hint">可以对题目设置知识点，或直接去刷题。</div>
                </div>
              </div>
            )}
            {levels.length === 0 && map.uncategorized.questionIds.length === 0 && <div className="card muted center" style={{ padding: 16 }}>这门课还没有题目，先到课程详情添加题库。</div>}
          </div>
          <p className="permission-hint" style={{ marginTop: 10 }}>
            关卡进度由真实答题记录实时计算（答对的题才计入），游戏不会修改你的答题成绩；未答对 60% 的通关要求前，下一关保持锁定。课程通关（全部普通关卡 + 最终挑战）后会解锁专属通关勋章。
          </p>
          {map.finalCompleted && <div className="reward-msg" style={{ marginTop: 8 }}><Trophy size={15} /> 本课程最终挑战已通过！通关勋章已收入勋章收藏册。</div>}
        </>
      )}
    </div>
  )
}

// ================= 勋章收藏册 =================

export function MedalsPage({ onBack }: { onBack: () => void }) {
  const [book, setBook] = useState<Awaited<ReturnType<typeof getMedalBook>> | null>(null)
  const [showcase, setShowcase] = useState<string[]>([])
  const [filter, setFilter] = useState<'all' | 'unlocked' | 'locked'>('all')
  const [msg, setMsg] = useState('')
  const reload = async () => {
    const [b, dress] = await Promise.all([getMedalBook(), getDressProfile()])
    setBook(b); setShowcase(dress.showcase ?? [])
  }
  useEffect(() => { void reload() }, [])

  const toggleShowcase = async (id: string) => {
    const cur = showcase.includes(id) ? showcase.filter((x) => x !== id) : [...showcase, id]
    if (cur.length > 3) { setMsg('展示勋章最多 3 枚'); return }
    const chosen = await setShowcaseMedals(cur)
    setShowcase(chosen)
    setMsg('展示勋章已更新')
  }
  if (!book) return <div className="page"><div className="card muted center">加载中…</div></div>
  const list = book.defs.filter((d) => filter === 'all' ? true : filter === 'unlocked' ? !!d.unlockedAt : !d.unlockedAt)

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onBack}><ChevronRight size={18} style={{ transform: 'rotate(180deg)' }} /> 返回冒险乐园</button>
      </div>
      <div className="page-header">
        <div><h1>勋章收藏册</h1><p className="subtitle">已解锁 {book.unlockedCount}/{book.defs.length} 枚 · 每个勋章只能解锁一次</p></div>
      </div>
      {msg && <div className="reward-msg" role="status" style={{ marginBottom: 8 }}>{msg}</div>}
      <div className="toolbar-row">
        <select className="input" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="筛选勋章">
          <option value="all">全部勋章</option>
          <option value="unlocked">已获得</option>
          <option value="locked">未解锁</option>
        </select>
      </div>
      <div className="ach-grid" style={{ marginTop: 8 }}>
        {list.map((m) => {
          const unlocked = !!m.unlockedAt
          const shown = showcase.includes(m.id)
          // 隐藏成就未解锁时不剧透标题与条件
          const hideInfo = m.hidden && !unlocked
          return (
            <div key={m.id} className={`ach-item medal-${m.rarity} ${unlocked ? 'unlocked' : ''}`}>
              <div className="ach-medal">{unlocked ? <Trophy size={22} /> : <Lock size={20} />}</div>
              <div className={`chip rarity-${m.rarity}`}>{RARITY_LABELS[m.rarity]}</div>
              <div className="ach-title">{hideInfo ? '???' : m.title}</div>
              <div className="ach-desc">{hideInfo ? '隐藏成就，达成条件后揭晓' : m.description}</div>
              <div className="ach-date locked" style={{ color: unlocked ? undefined : undefined }}>{unlocked ? new Date(m.unlockedAt!).toLocaleDateString('zh-CN') + ' 解锁' : '未解锁'}</div>
              {unlocked && (
                <button className={`btn btn-sm ${shown ? 'btn-primary' : 'btn-secondary'}`} onClick={() => toggleShowcase(m.id)}>
                  <Star size={12} /> {shown ? '已展示' : '设为展示'}
                </button>
              )}
            </div>
          )
        })}
      </div>
      <p className="permission-hint" style={{ marginTop: 10 }}>
        稀有度：普通 / 稀有 / 史诗 / 传说（颜色区分）。隐藏成就在解锁前不显示标题与条件。已解锁的勋章可以在个人主页/装扮页展示（最多 3 枚）。
      </p>
    </div>
  )
}

// ================= 个人形象装扮 =================

export function DressPage({ onBack }: { onBack: () => void }) {
  const [cat, setCat] = useState<Awaited<ReturnType<typeof getDressCatalog>> | null>(null)
  const [dress, setDress] = useState<Awaited<ReturnType<typeof getDressProfile>> | null>(null)
  const [balance, setBalance] = useState(0)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [avatar, setAvatar] = useState<string>(() => localStorage.getItem('gk-avatar') || '🎓')
  const [medals, setMedals] = useState<Awaited<ReturnType<typeof getMedalBook>> | null>(null)

  const reload = async () => {
    const [c, d, ledger, m] = await Promise.all([
      getDressCatalog(), getDressProfile(), db.rewardLedger.toArray(), getMedalBook(),
    ])
    setCat(c); setDress(d); setBalance(ledger.reduce((s, e) => s + e.delta, 0)); setMedals(m)
  }
  useEffect(() => { void reload() }, [])

  const pickAvatar = (a: string) => { setAvatar(a); localStorage.setItem('gk-avatar', a) }

  const equip = async (slot: DressSlot, id: string) => {
    if (busy) return
    setBusy(true); setMsg('')
    try { await equipDress(slot, id); setMsg('已更换装扮'); await reload() }
    catch (e) { setMsg(e instanceof Error ? e.message : '更换失败') } finally { setBusy(false) }
  }

  const buy = async (id: string) => {
    if (busy) return
    setBusy(true); setMsg('')
    try {
      const r = await buyDressItem(id)
      setMsg(`兑换成功，扣除 ${r.spent} 积分`); await reload()
    } catch (e) { setMsg(e instanceof Error ? e.message : '兑换失败') } finally { setBusy(false) }
  }

  const equipPetSkin = async (id: string) => {
    if (busy) return
    setBusy(true); setMsg('')
    try { await equipDress('petSkin', id); setMsg('宠物皮肤已更换'); await reload() }
    catch (e) { setMsg(e instanceof Error ? e.message : '更换失败') } finally { setBusy(false) }
  }

  if (!cat || !dress) return <div className="page"><div className="card muted center">加载中…</div></div>
  const ownedSkins = dress.owned
  const slotItems = (slot: DressSlot) => cat.items.filter((i) => i.slot === slot)
  const showcaseMedals = (medals?.defs ?? []).filter((m) => m.unlockedAt && (dress.showcase ?? []).includes(m.id))

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onBack}><ChevronRight size={18} style={{ transform: 'rotate(180deg)' }} /> 返回冒险乐园</button>
      </div>
      <div className="page-header">
        <div><h1>个人形象装扮</h1><p className="subtitle">头像 · 头像框 · 背景 · 称号 · 宠物皮肤 · 展示勋章（装扮不影响成绩）</p></div>
      </div>
      {msg && <div className="reward-msg" role="status" style={{ marginBottom: 8 }}>{msg}</div>}

      {/* 预览 */}
      <div className={`card adv-profile-preview ${dressBgClass(dress.background)}`}>
        <div className={`adv-avatar-frame ${dress.avatarFrame.replace('frame-', 'frame-')}`}>
          <span style={{ fontSize: 40 }}>{avatar}</span>
        </div>
        <div>
          <div className="adv-profile-name">{avatar} 学习中的我 <span className="chip orange">{titleDisplayName(dress.title, '萌新学者')}</span></div>
          <div className="adv-profile-sub">积分余额 {balance} · 已拥有装扮 {dress.owned.length} 件</div>
          <div style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {showcaseMedals.length > 0 ? showcaseMedals.map((m) => <span key={m.id} className={`chip rarity-${m.rarity}`}><Trophy size={11} /> {m.title}</span>) : <span className="chip">还没有设置展示勋章</span>}
          </div>
        </div>
      </div>

      <div className="section-title">头像</div>
      <div className="adv-avatar-picker">
        {['🎓', '🐣', '🐉', '🐦', '📚', '🧠', '🌟', '🐱', '🐰', '🦊'].map((a) => (
          <button key={a} className={`adv-avatar-opt ${avatar === a ? 'active' : ''}`} onClick={() => pickAvatar(a)}>{a}</button>
        ))}
      </div>

      {(['avatarFrame', 'background', 'title'] as DressSlot[]).map((slot) => (
        <div key={slot}>
          <div className="section-title">{DRESS_SLOT_LABELS[slot]}</div>
          <div className="list">
            {slotItems(slot).map((it) => (
              <div key={it.id} className="list-row">
                <span className={`icon-badge rarity-${it.rarity}`}><Sparkles size={16} /></span>
                <div className="grow">
                  <div className="title">{it.name} <span className={`chip rarity-${it.rarity}`}>{RARITY_LABELS[it.rarity]}</span></div>
                  <div className="sub">{it.desc} · {it.unlock === 'default' ? '默认拥有' : it.unlock === 'points' ? `兑换需要 ${it.price} 积分` : '学习或开宝箱解锁'}{it.owned ? ' · 已拥有' : ''}</div>
                </div>
                {it.equipped ? (
                  <span className="chip green">佩戴中</span>
                ) : it.owned ? (
                  <button className="btn btn-secondary btn-sm" onClick={() => equip(slot, it.id)} disabled={busy}>佩戴</button>
                ) : it.unlock === 'points' ? (
                  <button className="btn btn-primary btn-sm" onClick={() => buy(it.id)} disabled={busy || balance < (it.price ?? 0)}>{it.price} 积分兑换</button>
                ) : (
                  <span className="chip"><Lock size={11} /> 未解锁</span>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}

      <div className="section-title">宠物皮肤</div>
      <div className="list">
        {PET_SKINS.map((s) => {
          const owned = ownedSkins.includes(s.id) || s.unlock === 'default'
          const active = dress.petSkin === s.id
          return (
            <div key={s.id} className="list-row">
              <span className="icon-badge orange"><PetFigure species={s.species} size={34} still /></span>
              <div className="grow">
                <div className="title">{s.name} {active && <span className="chip green">使用中</span>}</div>
                <div className="sub">{s.desc} · {s.unlock === 'chest' ? '每日宝箱概率掉落' : s.unlock === 'stage' ? '宠物达到阶段解锁' : s.unlock === 'course' ? '完成任意课程解锁' : '默认拥有'}</div>
              </div>
              {active ? null : owned ? <button className="btn btn-secondary btn-sm" onClick={() => equipPetSkin(s.id)} disabled={busy}>装备</button> : <span className="chip"><Lock size={11} /> 未解锁</span>}
            </div>
          )
        })}
      </div>
      <p className="permission-hint" style={{ marginTop: 10 }}>
        积分兑换：扣除积分会写入统一积分账本（明细可查），同一装扮只扣一次；装扮、头像、勋章只影响展示，不影响答题正确率、考试成绩与实际学习数据。
      </p>
    </div>
  )
}

// ================= AI 学习伙伴 =================

export function AiPartnerPage({ onBack, notify }: { onBack: () => void; notify: (m: string) => void }) {
  const [partner, setPartner] = useState<Awaited<ReturnType<typeof getAiPartner>> | null>(null)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [nameInput, setNameInput] = useState('')
  const [editingName, setEditingName] = useState(false)
  const [wrongList, setWrongList] = useState<{ id: string; content: string; userAnswer: string; correctAnswer: string; courseName: string }[]>([])
  const [ctxQuestion, setCtxQuestion] = useState<{ id: string; content: string; options: string[]; correctAnswer: string; userAnswer: string; courseName: string } | null>(null)
  const [shortDraft, setShortDraft] = useState('')
  const [mode, setMode] = useState<'chat' | 'wrong' | 'short' | 'exam'>('chat')
  const [examAsk, setExamAsk] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)

  const reload = async () => {
    const p = await getAiPartner()
    setPartner(p); setNameInput(p.name)
    // 最近错题（未掌握优先）
    const [wrongs, courses, questions] = await Promise.all([db.wrongQuestions.toArray(), db.courses.toArray(), db.questions.toArray()])
    const qm = new Map(questions.map((q) => [q.id, q]))
    const cm = new Map(courses.map((c) => [c.id, c.name]))
    const list = wrongs.filter((w) => !w.mastered).slice(0, 12).map((w) => {
      const q = qm.get(w.questionId)
      return q ? { id: q.id, content: q.content, userAnswer: w.userAnswer, correctAnswer: q.correctAnswer, courseName: cm.get(w.courseId) ?? '' } : null
    }).filter(Boolean) as typeof wrongList
    setWrongList(list)
  }
  useEffect(() => { void reload() }, [])
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }, [partner?.messages.length])

  if (!partner) return <div className="page"><div className="card muted center">加载中…</div></div>

  const aiConfigured = (() => { try { return !!JSON.parse(localStorage.getItem('gk-ai-settings') || '{}').apiKey } catch { return false } })()

  const send = async (text?: string) => {
    const content = (text ?? input).trim()
    if (!content || busy) return
    setBusy(true); setError('')
    const ctx: AiContext | undefined = ctxQuestion ? {
      kind: mode === 'short' ? 'short' : 'wrong',
      question: ctxQuestion.content, options: ctxQuestion.options, userAnswer: ctxQuestion.userAnswer, correctAnswer: ctxQuestion.correctAnswer, courseName: ctxQuestion.courseName,
    } : mode === 'exam' ? { kind: 'exam' } : undefined
    try {
      const r = await chatWithAi(partner, content, ctx)
      setPartner(r.partner)
      setInput(''); setShortDraft(''); setExamAsk('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'AI 暂时不可用，请稍后再试。其它学习功能不受影响。')
    } finally { setBusy(false) }
  }

  const saveName = async () => {
    const p = await updateAiPartner({ name: nameInput })
    setPartner(p); setEditingName(false); notify(`AI 伙伴已命名为「${p.name}」`)
  }
  const changeRole = async (role: AiRole) => {
    const p = await updateAiPartner({ role })
    setPartner(p)
  }

  const pickWrong = (w: typeof wrongList[number]) => {
    // 去数据库拿选项
    db.questions.get(w.id).then((q) => {
      if (!q) return
      setCtxQuestion({ id: q.id, content: q.content, options: q.options, correctAnswer: q.correctAnswer, userAnswer: w.userAnswer, courseName: w.courseName })
      setMode('wrong'); setInput(`这道题我选了「${w.userAnswer}」，为什么不对？`)
      setEditingName(false)
    })
  }

  const clearChat = async () => {
    const p = await clearAiMessages()
    setPartner(p); setError('')
  }

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onBack}><ChevronRight size={18} style={{ transform: 'rotate(180deg)' }} /> 返回冒险乐园</button>
      </div>
      <div className="page-header">
        <div><h1>AI 学习伙伴</h1><p className="subtitle">讲解错题 · 模拟考官提问 · 简答题训练（使用你已配置的 DeepSeek）</p></div>
      </div>

      {/* 伙伴卡 */}
      <div className="card adv-ai-head">
        <div className="adv-ai-avatar"><Heart size={22} /></div>
        <div className="grow">
          {editingName ? (
            <div className="sheet-actions" style={{ marginTop: 0 }}>
              <input className="input" style={{ maxWidth: 150 }} value={nameInput} onChange={(e) => setNameInput(e.target.value)} maxLength={12} aria-label="AI 伙伴名字" />
              <button className="btn btn-primary btn-sm" onClick={saveName}>保存</button>
              <button className="btn btn-secondary btn-sm" onClick={() => { setEditingName(false); setNameInput(partner.name) }}>取消</button>
            </div>
          ) : (
            <button className="link-btn" style={{ fontSize: 18, fontWeight: 800 }} onClick={() => setEditingName(true)} title="点击改名">{partner.name} <span className="chip purple">{AI_ROLE_LABELS[partner.role]}</span></button>
          )}
          <div className="permission-hint" style={{ marginTop: 2 }}>
            {aiConfigured ? '已检测到 DeepSeek 配置，可直接使用。' : '尚未配置 DeepSeek Key：请到「我的 → AI 辅导」填写一次；其它学习功能不受影响。'}
          </div>
        </div>
        <button className="icon-btn" aria-label="清空对话" onClick={clearChat}><RefreshCw size={16} /></button>
      </div>

      <div className="sheet-actions" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
        {(Object.keys(AI_ROLE_LABELS) as AiRole[]).map((r) => (
          <button key={r} className={`btn btn-sm ${partner.role === r ? 'btn-primary' : 'btn-secondary'}`} onClick={() => changeRole(r)}>{AI_ROLE_LABELS[r]}</button>
        ))}
      </div>

      {/* 模式切换 */}
      <div className="adv-ai-modes">
        {([['chat', '自由提问'], ['wrong', '错题讲解'], ['short', '简答训练'], ['exam', '模拟考试提问']] as const).map(([m, label]) => (
          <button key={m} className={`adv-ai-mode ${mode === m ? 'active' : ''}`} onClick={() => { setMode(m); setCtxQuestion(null) }}>{label}</button>
        ))}
      </div>

      {mode === 'wrong' && (
        <div className="card" style={{ marginTop: 8 }}>
          <div className="adv-tile-title"><MessageCircle size={15} /> 选择一道错题让我讲解</div>
          {wrongList.length === 0 ? <div className="permission-hint">错题本里还没有未掌握的错题。</div> : (
            <div className="list" style={{ marginTop: 6 }}>
              {wrongList.map((w) => (
                <button key={w.id} className="list-row" onClick={() => pickWrong(w)}>
                  <span className="icon-badge red"><Star size={15} /></span>
                  <div className="grow"><div className="title" style={{ whiteSpace: 'normal' }}>{w.content.slice(0, 60)}</div><div className="sub">{w.courseName} · 我的答案 {w.userAnswer}</div></div>
                </button>
              ))}
            </div>
          )}
          {ctxQuestion && <div className="import-msg ok" style={{ marginTop: 8 }}>已带入：{ctxQuestion.content.slice(0, 50)}…（我的答案 {ctxQuestion.userAnswer}）</div>}
        </div>
      )}
      {mode === 'short' && (
        <div className="card" style={{ marginTop: 8 }}>
          <div className="adv-tile-title"><Sparkles size={15} /> 简答题训练</div>
          <p className="permission-hint" style={{ marginBottom: 6 }}>写下你的简答思路，{partner.name} 会按采分点检查并给出改进建议（练习用，不是平台标准答案）。</p>
          <textarea className="textarea" rows={3} value={shortDraft} onChange={(e) => setShortDraft(e.target.value)} placeholder="例如：我的简答内容……" />
          <div className="sheet-actions" style={{ marginTop: 8 }}>
            <button className="btn btn-primary btn-sm" disabled={busy || !shortDraft.trim()} onClick={() => send(`请按采分点点评我的简答：\n${shortDraft}\n并告诉我还可以补充哪些要点。`)}>让 {partner.name} 点评</button>
          </div>
        </div>
      )}
      {mode === 'exam' && (
        <div className="card" style={{ marginTop: 8 }}>
          <div className="adv-tile-title"><Swords size={15} /> 模拟考试提问</div>
          <p className="permission-hint" style={{ marginBottom: 6 }}>让 {partner.name} 以{AI_ROLE_LABELS[partner.role]}的身份出一道小题或追问，帮你练习。</p>
          <input className="input" value={examAsk} onChange={(e) => setExamAsk(e.target.value)} placeholder="例如：帮我出 2 道经济效益类的小题，然后等我回答" />
          <div className="sheet-actions" style={{ marginTop: 8 }}>
            <button className="btn btn-primary btn-sm" disabled={busy || !examAsk.trim()} onClick={() => send(`请以${AI_ROLE_LABELS[partner.role]}的身份：${examAsk}`)}>开始提问</button>
          </div>
        </div>
      )}

      {/* 对话区 */}
      <div className="card adv-chat" style={{ marginTop: 10 }}>
        {partner.messages.length === 0 ? (
          <div className="center muted" style={{ padding: '18px 8px', fontSize: 13.5 }}>
            {partner.name}：你好！我可以帮你讲解错题、追问思路、模拟考官提问。选上面的模式，或者直接在下面问我。
          </div>
        ) : (
          <div className="adv-chat-list">
            {partner.messages.map((m, i) => (
              <div key={i} className={`adv-bubble ${m.role === 'user' ? 'me' : 'ai'}`}>
                <div className="adv-bubble-who">{m.role === 'user' ? '我' : `${partner.name}（${AI_ROLE_LABELS[partner.role]}）`}</div>
                <div className="adv-bubble-text">{m.content}</div>
                {m.role === 'assistant' && <div className="adv-bubble-tag">AI 解释（非平台标准答案，请以教材/平台公布为准）</div>}
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
        )}
        {error && <div className="form-error" style={{ marginTop: 8 }} role="alert">{error}</div>}
      </div>

      <div className="adv-composer" style={{ marginTop: 8 }}>
        <textarea className="textarea" rows={2} value={input} onChange={(e) => setInput(e.target.value)} placeholder={ctxQuestion ? '针对这道错题继续提问……' : `问 ${partner.name} 任何学习问题……`} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() } }} />
        <button className="btn btn-primary" disabled={busy || !input.trim()} onClick={() => send()}><Send size={16} /> {busy ? '思考中…' : '发送'}</button>
      </div>
      <p className="permission-hint" style={{ marginTop: 8 }}>
        说明：AI 回答仅作学习解释，不代表平台或官方标准答案；涉及考试标准答案请以平台公布为准。API Key 只保存在本机，不会暴露在公开页面或仓库里。若 AI 不可用，其它学习功能照常使用。
      </p>
    </div>
  )
}

// ================= 年度学习报告 =================

export function YearReportPage({ onBack }: { onBack: () => void }) {
  const [report, setReport] = useState<YearReport | null>(null)
  const [year, setYear] = useState(new Date().getFullYear())
  const [image, setImage] = useState<string | null>(null)
  const [msg, setMsg] = useState('')

  const generate = async (y: number) => {
    setMsg('')
    const r = await buildYearReport(y)
    setReport(r)
    // 首次生成发勋章「年度总结」
    try {
      const { grantMedal } = await import('../db/adventure')
      const u = await grantMedal('report-first')
      if (u) setMsg(`解锁成就「年度总结」`)
    } catch { /* ignore */ }
    // 记一笔里程碑（不修改学习数据）
    try { await db.meta.put({ key: 'report-generated', value: { year: y, at: Date.now() } }) } catch { /* ignore */ }
  }
  useEffect(() => { void generate(year) }, [year])

  const makeImage = async () => {
    try {
      const r = report ?? await buildYearReport(year)
      const dataUrl = renderReportImage(r)
      setImage(dataUrl)
      setMsg('报告图片已生成，可长按保存或下载分享')
    } catch (e) { setMsg(e instanceof Error ? e.message : '生成图片失败') }
  }
  const downloadImage = () => {
    if (!image) return
    const name = `广开助手-${year}年度学习报告.png`
    // iOS 原生端：data URL → 沙盒 Cache 文件 + 系统分享面板（存储到文件 / 照片 / AirDrop）
    void (async () => {
      try {
        const { base64 } = splitDataUrl(image)
        const nativeRes = await saveNativeBase64(name, base64)
        if (nativeRes === 'shared') { setMsg('报告图片已导出（原生分享：可存储到文件或相册）'); return }
        if (nativeRes === 'cancel') { setMsg('已取消分享（未导出图片）'); return }
        if (nativeRes === 'error' && isNativeApp()) { setMsg('原生分享不可用，正在改用浏览器下载') }
      } catch { /* 回退到网页下载 */ }
      try {
        const a = document.createElement('a')
        a.href = image
        a.download = name
        a.click()
      } catch { setMsg('导出失败：请长按图片保存到相册') }
    })()
  }

  if (!report) return <div className="page"><div className="card muted center">正在生成报告…</div></div>
  const maxMonth = Math.max(1, ...report.trend.map((t) => t.answers))

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onBack}><ChevronRight size={18} style={{ transform: 'rotate(180deg)' }} /> 返回冒险乐园</button>
      </div>
      <div className="page-header">
        <div><h1>学习年度报告</h1><p className="subtitle">数据全部来自你的真实学习记录，不编造</p></div>
      </div>
      {msg && <div className="reward-msg" role="status" style={{ marginBottom: 8 }}>{msg}</div>}

      <div className="toolbar-row">
        <button className="btn btn-secondary btn-sm" onClick={() => setYear((y) => y - 1)}>‹ {year - 1} 年</button>
        <span style={{ fontWeight: 800, fontSize: 18 }}>{year} 年</span>
        <button className="btn btn-secondary btn-sm" onClick={() => setYear((y) => y + 1)}>{year + 1} 年 ›</button>
      </div>

      <div className="card adv-report">
        <div className="adv-report-head">
          <div className="adv-report-title">{year} 年度学习报告</div>
          <div className="adv-report-sub">广开智能答题助手 · 学习冒险乐园</div>
        </div>
        <div className="stats-grid">
          <div className="stat-card"><div className="stat-top"><span>累计答题</span></div><div className="stat-value">{report.totalAnswers}<span className="stat-unit">题</span></div></div>
          <div className="stat-card"><div className="stat-top"><span>学习天数</span></div><div className="stat-value">{report.totalDays}<span className="stat-unit">天</span></div></div>
          <div className="stat-card"><div className="stat-top"><span>当前等级</span></div><div className="stat-value" style={{ fontSize: 20 }}>{report.level.name}</div></div>
          <div className="stat-card"><div className="stat-top"><span>积分余额</span></div><div className="stat-value">{report.totalPoints}</div></div>
        </div>
        <div className="adv-report-row"><b>最擅长课程：</b>{report.bestCourse ? <>{report.bestCourse.name}（正确率 {report.bestCourse.rate}%，本年度答 {report.bestCourse.answered} 题）</> : <span className="muted">本年度答题还不足 10 题，继续加油</span>}</div>
        <div className="adv-report-row"><b>最薄弱知识点：</b>{report.weakestPoint ? <>{report.weakestPoint.name}（错题本累计错 {report.weakestPoint.wrong} 次）</> : <span className="muted">暂无错题记录</span>}</div>
        <div className="adv-report-row"><b>年度签到：</b>{report.totalCheckins} 天 · 当前连续 {report.streak} 天</div>
        <div className="adv-report-row"><b>宠物成长：</b>{report.pet ? <><PetFigure artSpecies={report.pet.artSpecies} species={report.pet.emoji === '🐉' ? 'jiaolong' : report.pet.emoji === '🐦' ? 'fenghuang' : 'mochi'} stage={0} skin={undefined} size={26} still /> {report.pet.name} · {report.pet.stage}阶段 · 经验 {report.pet.exp}</> : <span className="muted">还没有宠物记录</span>}</div>
        <div className="adv-report-row"><b>获得勋章：</b>{report.medals.length > 0 ? report.medals.slice(0, 10).map((m) => <span key={m.id} className="chip"><Trophy size={11} /> {m.title}</span>) : <span className="muted">还没有勋章</span>}</div>

        <div className="section-title" style={{ margin: '14px 0 6px', fontSize: 13 }}>学习进步趋势（每月答题数）</div>
        <div className="adv-trend">
          {report.trend.map((t) => (
            <div key={t.month} className="adv-trend-col">
              <div className="adv-trend-bar-wrap"><div className="adv-trend-bar" style={{ height: `${Math.round((t.answers / maxMonth) * 100)}%` }} title={`${t.month} 月：${t.answers} 题`} /></div>
              <div className="adv-trend-num">{t.answers || ''}</div>
              <div className="adv-trend-label">{t.month}月</div>
            </div>
          ))}
        </div>
      </div>

      <div className="sheet-actions" style={{ marginTop: 10 }}>
        <button className="btn btn-primary" onClick={makeImage}><ImageIcon size={16} /> 生成分享图片</button>
        <button className="btn btn-secondary" onClick={() => generate(year)}><RefreshCw size={16} /> 刷新数据</button>
      </div>
      {image && (
        <div className="card" style={{ marginTop: 10 }}>
          <img src={image} alt={`${year} 年度学习报告`} style={{ width: '100%', borderRadius: 12 }} />
          <div className="sheet-actions" style={{ marginTop: 8 }}>
            <button className="btn btn-primary btn-sm" onClick={downloadImage}>下载图片</button>
            <button className="btn btn-secondary btn-sm" onClick={() => setImage(null)}>关闭预览</button>
          </div>
          <p className="permission-hint" style={{ marginTop: 6 }}>手机浏览器也可长按图片保存；分享图片只包含你的年度学习统计。</p>
        </div>
      )}
      <p className="permission-hint" style={{ marginTop: 10 }}>
        报告统计范围：{year} 年内已判分的答题记录（答题数按不同题目去重）与签到记录；最擅长课程要求本年度答题 ≥10 题；最薄弱知识点来自错题本的错误次数汇总。数据为空的项目显示为暂无，不会编造。
      </p>
    </div>
  )
}
