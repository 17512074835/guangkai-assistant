/** 学习冒险乐园（v0.9.0）：冒险主页面 —— 宠物、每日宝箱、每日挑战、冒险地图入口 */
import { useEffect, useRef, useState } from 'react'
import {
  Sparkles, Gift, Swords, Map, ChevronRight, Star, Heart, RefreshCw, Trophy, Clock, Lock, CheckCircle2, Play,
} from 'lucide-react'
import { db } from '../db'
import { loadPrefs } from '../lib/prefs'
import { localDateStr, getRewardSummary } from '../db/reward'
import {
  getPetView, renamePet, interactPet, equipPetSkin, switchPetSpecies,
  getChestStatus, openChest,
  getChallengeStatus, startChallenge, answerChallenge, timeoutChallenge,
} from '../db/adventure'
import {
  PET_SPECIES, PET_SKINS, PET_INTERACTIONS, PET_STAGES, CHEST_REQUIRED_ANSWERS, RARITY_LABELS,
  DAILY_CHALLENGE_SIZE, DAILY_CHALLENGE_SECONDS, DAILY_CHALLENGE_REWARD_POINTS,
} from '../db/adventure-types'
import type { PetView } from '../db/adventure'
import type { Question } from '../db/types'
import { PetFigure } from '../components/PetArt'

export type AdventureSub = 'home' | 'pet' | 'chest' | 'challenge' | 'map' | 'medals' | 'dress' | 'ai' | 'report'

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** 冒险乐园首页：宠物卡 + 宝箱 + 每日挑战 + 各入口 */
export function AdventureHome({ go }: { go: (tab: any, arg?: any) => void }) {
  const today = localDateStr()
  const [petView, setPetView] = useState<PetView | null>(null)
  const [chest, setChest] = useState<Awaited<ReturnType<typeof getChestStatus>> | null>(null)
  const [challenge, setChallenge] = useState<Awaited<ReturnType<typeof getChallengeStatus>> | null>(null)
  const [courses, setCourses] = useState<{ id: string; name: string }[]>([])
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof getRewardSummary>> | null>(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [chestAnim, setChestAnim] = useState<{ open: boolean; reward?: { name: string; rarity: string } }>({ open: false })

  const reload = async () => {
    const [pv, cs, ch, list, sum] = await Promise.all([
      getPetView(), getChestStatus(today), getChallengeStatus(today),
      db.courses.orderBy('name').toArray(), getRewardSummary(today),
    ])
    setPetView(pv); setChest(cs); setChallenge(ch); setCourses(list.map((c) => ({ id: c.id, name: c.name }))); setSummary(sum)
  }
  useEffect(() => { void reload() }, [today])
  // 每日挑战倒计时每秒刷新
  useEffect(() => {
    const t = setInterval(() => { void getChallengeStatus(today).then(setChallenge) }, 1000)
    return () => clearInterval(t)
  }, [today])

  const doCheckin = async () => {
    if (busy) return
    setBusy(true); setMsg('')
    try {
      const { manualCheckIn } = await import('../db/reward')
      const r = await manualCheckIn()
      setMsg(r.message || (r.ok ? '签到成功' : '今天已经签到过了'))
      await reload()
    } catch (e) { setMsg(e instanceof Error ? e.message : '签到失败') } finally { setBusy(false) }
  }

  const doOpenChest = async () => {
    if (busy || !chest) return
    setBusy(true); setMsg('')
    try {
      const r = await openChest()
      setChestAnim({ open: true, reward: { name: r.reward.name, rarity: r.reward.rarity } })
      setMsg(r.message)
      await reload()
    } catch (e) { setMsg(e instanceof Error ? e.message : '开箱失败') } finally { setBusy(false) }
  }

  const pv = petView
  const stage = pv ? pv.stage : null
  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>学习冒险乐园</h1>
          <p className="subtitle">宠物 · 宝箱 · 挑战赛 · 冒险地图</p>
        </div>
      </div>

      {msg && <div className="reward-msg" role="status" style={{ marginBottom: 8 }}>{msg}</div>}

      {/* 宠物卡 */}
      {pv && stage && (
        <div className="card adv-pet-card" onClick={() => go('adventure', 'pet')} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') go('adventure', 'pet') }}>
          <div className="adv-pet-top">
            <div className={`adv-pet-avatar ${pv.mood === 'miss-you' ? 'miss' : ''}`}>
              <span className="adv-pet-emoji"><PetFigure artSpecies={pv.artSpecies} species={pv.pet.species} stage={pv.stage.stage} skin={pv.pet.skin} customArt={pv.customArt} size={64} still={!loadPrefs().animations} /></span>
              <span className="adv-pet-pet-tag">{PET_SPECIES[pv.pet.species].name} · {pv.pet.skin === 'classic' ? '初始' : PET_SKINS.find((s) => s.id === pv.pet.skin)?.name ?? pv.pet.skin}</span>
            </div>
            <div className="adv-pet-info">
              <div className="adv-pet-name">{pv.pet.name} <span className="chip orange">{stage.name}</span></div>
              <div className="adv-pet-mood">{pv.moodText}</div>
              <div className="reward-progress" style={{ marginTop: 6 }}>
                <div className="reward-progress-bar" style={{ width: `${Math.round(stage.progress * 100)}%` }} />
              </div>
              <div className="reward-progress-text" style={{ marginTop: 4 }}>
                {stage.next ? <>经验 {pv.pet.exp} / {stage.next.minExp} · 进化到「{stage.next.name}」还差 {stage.next.minExp - pv.pet.exp}</> : <>经验 {pv.pet.exp} · 已成长到「成年」</>}
              </div>
            </div>
            <ChevronRight size={18} className="chevron" style={{ alignSelf: 'center' }} />
          </div>
        </div>
      )}

      {/* 积分与今日概览 */}
      {summary && (
        <div className="adv-stats">
          <div className="adv-stat"><div className="v">{summary.totalPoints}</div><div className="l">积分余额</div></div>
          <div className="adv-stat"><div className="v">{summary.level.name}</div><div className="l">当前等级</div></div>
          <div className="adv-stat"><div className="v">{summary.streak} 天</div><div className="l">连续签到</div></div>
          <div className="adv-stat"><div className="v">{summary.day.earned}/100</div><div className="l">今日积分</div></div>
        </div>
      )}

      {/* 今日签到 + 宝箱 */}
      <div className="adv-grid2">
        <div className="card adv-tile">
          <div className="adv-tile-title"><Sparkles size={16} /> 今日签到</div>
          {summary?.checkedInToday ? (
            <div className="adv-tile-body adv-done"><CheckCircle2 size={30} /><div>今日已打卡</div><div className="adv-tile-sub">连续 {summary.streak} 天 · 累计 {summary.totalCheckins} 天</div></div>
          ) : (
            <>
              <div className="adv-tile-body"><Sparkles size={30} /><div>签到 +5 积分</div><div className="adv-tile-sub">还会给 {pv?.pet.name ?? '宠物'} +3 经验</div></div>
              <button className="btn btn-primary btn-block" onClick={doCheckin} disabled={busy}>今日签到</button>
            </>
          )}
        </div>
        <div className="card adv-tile">
          <div className="adv-tile-title"><Gift size={16} /> 每日宝箱</div>
          {chest?.claimed ? (
            <div className="adv-tile-body adv-done">
              <span className="adv-chest-svg opened">🎁</span>
              <div>今日已开箱</div><div className="adv-tile-sub">{chest.record?.reward.name}</div>
            </div>
          ) : (
            <>
              <div className="adv-tile-body">
                <span className={`adv-chest-svg ${chest?.available ? 'ready' : ''}`}>🎁</span>
                {chest?.available && <span className="adv-chest-glow" />}
                <div>{chest?.available ? '宝箱可以开了！' : '完成今日任务解锁'}</div>
                <div className="adv-tile-sub">今日有效答题 {chest?.progressAnswers ?? 0}/{CHEST_REQUIRED_ANSWERS}{chest?.reasons.length ? ' · ' + chest.reasons.join('，') : ''}</div>
              </div>
              <button className="btn btn-primary btn-block" onClick={doOpenChest} disabled={busy || !chest?.available}>开启宝箱</button>
            </>
          )}
        </div>
      </div>

      {/* 每日挑战 */}
      {challenge && (
        <div className="card adv-tile">
          <div className="adv-tile-title"><Swords size={16} /> 每日挑战赛 <span className="chip blue">{DAILY_CHALLENGE_SIZE} 题 · {DAILY_CHALLENGE_SECONDS / 60} 分钟</span></div>
          <div className="adv-challenge-row">
            <div className="adv-challenge-info">
              <div>个人最高分 <b>{challenge.bestScore}</b> · 最高连击 <b>{challenge.bestCombo}</b></div>
              <div className="adv-tile-sub">
                {challenge.started && !challenge.finished
                  ? `已答 ${challenge.challenge.correctIds.length + challenge.challenge.wrongIds.length}/${DAILY_CHALLENGE_SIZE} · 连击 ${challenge.challenge.combo} · 剩余 ${fmtTime(challenge.secondsLeft)}`
                  : challenge.claimed
                    ? '今日已完成并领取奖励，可继续练习（不再重复发奖）'
                    : `完成全部题目奖励 +${DAILY_CHALLENGE_REWARD_POINTS} 积分（每天只发一次）`}
              </div>
            </div>
            <button className="btn btn-primary btn-sm" onClick={() => go('adventure', 'challenge')}>
              <Play size={14} /> {challenge.started && !challenge.finished ? '继续挑战' : '进入挑战'}
            </button>
          </div>
        </div>
      )}

      {/* 冒险地图 */}
      <div className="card adv-tile">
        <div className="adv-tile-title"><Map size={16} /> 知识冒险地图 <span className="chip">每门课程独立</span></div>
        <div className="adv-tile-sub" style={{ marginBottom: 8 }}>每个知识点一个关卡，答对 60% 解锁下一关；错题会成为特殊挑战。</div>
        <div className="adv-course-list">
          {courses.map((c) => (
            <button key={c.id} className="adv-course-chip" onClick={() => go('adventure', { sub: 'map', courseId: c.id })}>
              <Map size={14} /> {c.name} <ChevronRight size={14} />
            </button>
          ))}
        </div>
      </div>

      {/* 更多入口 */}
      <div className="adv-links">
        <button className="adv-link" onClick={() => go('adventure', 'medals')}><Trophy size={18} /><span>勋章收藏册</span><ChevronRight size={16} /></button>
        <button className="adv-link" onClick={() => go('adventure', 'dress')}><Sparkles size={18} /><span>个人形象装扮</span><ChevronRight size={16} /></button>
        <button className="adv-link" onClick={() => go('adventure', 'ai')}><Heart size={18} /><span>AI 学习伙伴</span><ChevronRight size={16} /></button>
        <button className="adv-link" onClick={() => go('adventure', 'report')}><Star size={18} /><span>学习年度报告</span><ChevronRight size={16} /></button>
      </div>

      {chestAnim.open && chestAnim.reward && (
        <div className="overlay" onClick={() => setChestAnim({ open: false })} role="presentation">
          <div className="sheet adv-chest-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="宝箱奖励">
            <div className={`adv-chest-reveal rarity-${chestAnim.reward.rarity}`}>
              <span className="adv-chest-emoji">🎁</span>
              <div className="adv-chest-rarity">{RARITY_LABELS[chestAnim.reward.rarity as keyof typeof RARITY_LABELS]}</div>
              <div className="adv-chest-name">{chestAnim.reward.name}</div>
              <div className="adv-tile-sub">奖励已保存到你的数据中</div>
            </div>
            <div className="sheet-actions"><button className="btn btn-primary btn-block" onClick={() => setChestAnim({ open: false })}>收下奖励</button></div>
          </div>
        </div>
      )}
    </div>
  )
}

/** 电子宠物页面：宠物状态、改名、互动、皮肤切换、进化 */
export function PetPage({ onBack }: { onBack: () => void }) {
  const [view, setView] = useState<PetView | null>(null)
  const [nameInput, setNameInput] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [evolve, setEvolve] = useState<{ from: string; to: string; emoji: string } | null>(null)
  const lastStageRef = useRef<number>(-1)

  const reload = async () => { const v = await getPetView(); setView(v); setNameInput(v.pet.name) }
  useEffect(() => { void reload() }, [])

  // 阶段变化 → 弹出进化庆祝层（从上一阶段升上来才弹）
  useEffect(() => {
    if (!view) return
    const cur = view.stage.stage
    if (lastStageRef.current >= 0 && cur > lastStageRef.current) {
      const names = ['幼崽', '少年', '青年', '成年']
      setEvolve({ from: names[lastStageRef.current] ?? '', to: view.stage.name, emoji: view.emoji })
    }
    lastStageRef.current = cur
  }, [view])

  if (!view) return <div className="page"><div className="card muted center">加载中…</div></div>
  const st = view.stage
  const pet = view.pet
  const petInteractionOn = loadPrefs().petEnabled
  const unlockedSkins = pet.unlockedSkins ?? []
  const skinDef = PET_SKINS.find((s) => s.id === pet.skin) ?? PET_SKINS[0]

  const saveName = async () => {
    if (busy) return
    setBusy(true); setMsg('')
    try {
      const p = await renamePet(nameInput)
      setMsg(`名字已改为「${p.name}」`)
      setEditingName(false)
      await reload()
    } catch (e) { setMsg(e instanceof Error ? e.message : '改名失败') } finally { setBusy(false) }
  }

  const doInteract = async (id: string) => {
    if (busy) return
    setBusy(true); setMsg('')
    try {
      const r = await interactPet(id)
      setMsg(`${r.pet.name}：${r.reply}`)
      await reload()
    } catch (e) { setMsg(e instanceof Error ? e.message : '互动失败') } finally { setBusy(false) }
  }

  const doEquip = async (skinId: string) => {
    if (busy) return
    setBusy(true); setMsg('')
    try { await equipPetSkin(skinId); setMsg('已换上新皮肤'); await reload() }
    catch (e) { setMsg(e instanceof Error ? e.message : '换肤失败') } finally { setBusy(false) }
  }

  const doSwitchSpecies = async (sp: typeof pet.species) => {
    if (busy) return
    setBusy(true); setMsg('')
    try { const p = await switchPetSpecies(sp); setMsg(`已切换为「${PET_SPECIES[p.species].name}」`); await reload() }
    catch (e) { setMsg(e instanceof Error ? e.message : '切换失败') } finally { setBusy(false) }
  }

  return (
    <div className="page">
      {evolve && (
        <div className="adv-evolve-overlay" role="dialog" aria-label="宠物进化" onClick={() => setEvolve(null)}>
          <div className="rays" />
          <div className="glow">{evolve.emoji}</div>
          <div className="t1">进化成功！{evolve.to}</div>
          <div className="t2">{pet.name} 从「{evolve.from}」成长到了「{evolve.to}」</div>
          <button className="btn btn-primary" onClick={(e) => { e.stopPropagation(); setEvolve(null) }}>太棒了</button>
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onBack}><ChevronRight size={18} style={{ transform: 'rotate(180deg)' }} /> 返回冒险乐园</button>
      </div>
      <div className="page-header">
        <div><h1>我的学习宠物</h1><p className="subtitle">一起学习一起成长，不会死亡、不会掉级</p></div>
      </div>

      {msg && <div className="reward-msg" role="status" style={{ marginBottom: 8 }}>{msg}</div>}

      <div className={`card adv-pet-stage ${view.mood === 'miss-you' ? 'miss' : ''}`}>
        <div className="adv-pet-big">
          <span className="adv-pet-big-emoji">{view.emoji}</span>
          <div className="adv-pet-skin-name">{skinDef.name}</div>
        </div>
        <div className="adv-pet-name-row">
          {editingName ? (
            <div className="sheet-actions" style={{ justifyContent: 'center' }}>
              <input className="input" style={{ maxWidth: 160 }} value={nameInput} onChange={(e) => setNameInput(e.target.value)} maxLength={12} aria-label="宠物名字" />
              <button className="btn btn-primary btn-sm" onClick={saveName} disabled={busy}>保存</button>
              <button className="btn btn-secondary btn-sm" onClick={() => { setEditingName(false); setNameInput(pet.name) }}>取消</button>
            </div>
          ) : (
            <button className="link-btn" style={{ fontSize: 22, fontWeight: 800 }} onClick={() => setEditingName(true)} title="点击改名">
              {pet.name} <span className="chip orange">{st.name}</span>
            </button>
          )}
        </div>
        <div className="adv-pet-mood" style={{ textAlign: 'center' }}>{view.moodText}</div>
        <div className="reward-progress" style={{ marginTop: 10 }}>
          <div className="reward-progress-bar" style={{ width: `${Math.round(st.progress * 100)}%` }} />
        </div>
        <div className="reward-progress-text" style={{ textAlign: 'center' }}>
          {st.next ? <>成长经验 {pet.exp} / {st.next.minExp} · 再获得 {st.next.minExp - pet.exp} 经验进化到「{st.next.name}」</> : <>成长经验 {pet.exp} · 已达到最高阶段「成年」</>}
        </div>
        <div className="adv-stages">
          {PET_STAGES.map((s) => (
            <div key={s.stage} className={`adv-stage-item ${st.stage >= s.stage ? 'reached' : ''}`}>
              <span>{s.stage === 0 ? '🥚' : s.stage === 1 ? '🐣' : s.stage === 2 ? '🐉' : '🐦'}</span>
              <span>{s.name}</span>
              <span className="adv-stage-exp">{s.minExp}+</span>
            </div>
          ))}
        </div>
        <div className="adv-pet-info-line">互动 {pet.interactions} 次 · 已解锁皮肤 {unlockedSkins.length} 个 · 今日成长经验 {pet.growth?.earnedToday ?? 0}/60（同一题每天只加一次）</div>
      </div>

      <div className="section-title">互动</div>
      {petInteractionOn ? (
        <div className="adv-interactions">
          {PET_INTERACTIONS.map((a) => (
            <button key={a.id} className="adv-interaction" onClick={() => doInteract(a.id)} disabled={busy}>
              <span style={{ fontSize: 22 }}>{a.emoji}</span><span>{a.label}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="card muted center" style={{ padding: 14, fontSize: 13.5 }}>宠物互动已在「设置」里关闭；可在 设置 → 宠物互动 重新开启。宠物仍会正常成长。</div>
      )}

      <div className="section-title">选择宠物（进化或解锁）</div>
      <div className="list">
        {(Object.keys(PET_SPECIES) as (keyof typeof PET_SPECIES)[]).map((sp) => {
          const info = PET_SPECIES[sp]
          const active = pet.species === sp
          return (
            <button key={sp} className="list-row" onClick={() => doSwitchSpecies(sp)}>
              <span className="icon-badge orange" style={{ fontSize: 18 }}>{info.emoji}</span>
              <div className="grow">
                <div className="title">{info.name} {active && <span className="chip green">当前</span>}</div>
                <div className="sub">{info.desc} · {info.unlock}</div>
              </div>
              {!active && <span className="link-btn">切换</span>}
            </button>
          )
        })}
      </div>

      <div className="section-title">皮肤与外观（部分通过开宝箱 / 学习解锁）</div>
      <div className="adv-skins">
        {PET_SKINS.map((s) => {
          const owned = unlockedSkins.includes(s.id)
          const active = pet.skin === s.id
          return (
            <div key={s.id} className={`adv-skin ${owned ? '' : 'locked'} ${active ? 'active' : ''}`}>
              <div className="adv-skin-emoji">{PET_SPECIES[s.species].emoji}</div>
              <div className="adv-skin-name">{s.name}</div>
              <div className="adv-skin-desc">{s.desc}</div>
              <div className="adv-skin-unlock">{owned ? (active ? '正在使用' : '已解锁') : s.unlock === 'chest' ? '每日宝箱概率掉落' : s.unlock === 'stage' ? `宠物达到「${PET_STAGES.find((x) => x.stage === s.stage)?.name}」解锁` : s.unlock === 'course' ? '完成任意一门课程解锁' : '未解锁'}</div>
              <button className="btn btn-sm btn-secondary" disabled={!owned || active || busy} onClick={() => doEquip(s.id)}>
                {active ? '已装备' : owned ? '装备' : <><Lock size={12} /> 未解锁</>}
              </button>
            </div>
          )
        })}
      </div>
      <p className="permission-hint" style={{ marginTop: 10 }}>
        成长经验获取：完成有效答题 +2（每天最多 60 经验，同一题当天只算一次）、错题复习 +3、每日签到 +3。宠物成熟后会自动进化并解锁新外观；长时间不学习只会「想你」，不会死亡、掉级或清空成长。
      </p>
    </div>
  )
}

/** 每日挑战页面：限时 10 题、连击、最高分、历史、每天只发一次奖励 */
export function ChallengePage({ onBack }: { onBack: () => void }) {
  const [status, setStatus] = useState<Awaited<ReturnType<typeof getChallengeStatus>> | null>(null)
  const [questions, setQuestions] = useState<Question[]>([])
  const [idx, setIdx] = useState(0)
  const [picked, setPicked] = useState<string[]>([])
  const [typed, setTyped] = useState('')
  const [feedback, setFeedback] = useState('')
  const [lastCorrect, setLastCorrect] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [secondsLeft, setSecondsLeft] = useState(DAILY_CHALLENGE_SECONDS)
  const [sessionDone, setSessionDone] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const finishRef = useRef(false)

  const reload = async () => {
    const s = await getChallengeStatus()
    setStatus(s)
    setSecondsLeft(s.secondsLeft)
    if (s.started) {
      const qs = await db.questions.bulkGet(s.challenge.questionIds) as (Question | undefined)[]
      setQuestions(qs.filter(Boolean) as Question[])
      // 跳到第一道还没答的题
      const done = new Set([...s.challenge.correctIds, ...s.challenge.wrongIds])
      const nextIdx = s.challenge.questionIds.findIndex((id) => !done.has(id))
      setIdx(nextIdx < 0 ? s.challenge.questionIds.length - 1 : nextIdx)
      setPicked([]); setTyped(''); setFeedback(''); setLastCorrect(null)
      finishRef.current = s.finished
    } else {
      setQuestions([])
    }
  }
  useEffect(() => { void reload() }, [])

  // 倒计时：到 0 自动结束（结束之后不能再答，也不能领完整奖励）
  useEffect(() => {
    if (!status?.challenge.startedAt || !status.started || status.finished) return
    const startedAt = status.challenge.startedAt
    const t = setInterval(() => {
      const left = Math.max(0, DAILY_CHALLENGE_SECONDS - Math.floor((Date.now() - startedAt) / 1000))
      setSecondsLeft(left)
      if (left <= 0 && !finishRef.current) {
        finishRef.current = true
        void timeoutChallenge().then(reload)
      }
    }, 1000)
    return () => clearInterval(t)
  }, [status?.challenge.startedAt, status?.started, status?.finished])

  if (!status) return <div className="page"><div className="card muted center">加载中…</div></div>
  const ch = status.challenge
  const total = ch.questionIds.length
  const done = ch.correctIds.length + ch.wrongIds.length
  const finished = status.finished || sessionDone
  const q = questions[idx]

  const begin = async () => {
    if (busy) return
    setBusy(true); setMsg(''); setSessionDone(false)
    try {
      await startChallenge()
      finishRef.current = false
      await reload()
    } catch (e) { setMsg(e instanceof Error ? e.message : '开始失败') } finally { setBusy(false) }
  }

  const toggleOption = (key: string) => {
    if (!q) return
    if (q.type === 'multiple') setPicked((cur) => (cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key].sort()))
    else setPicked([key])
  }

  const submit = async () => {
    if (!q || busy) return
    if (lastCorrect !== null) return
    const isText = q.type === 'short' || q.type === 'fill'
    const answer = isText ? typed.trim() : picked.join('')
    if (!answer) { setFeedback('请先作答'); return }
    setBusy(true); setFeedback('')
    try {
      const r = await answerChallenge(q.id, answer)
      setLastCorrect(r.correct)
      setFeedback(r.correct ? `答对了！连击 ×${r.combo}，当前得分 ${r.score}` : `答错了，正确答案：${r.correctAnswer}（连击中断）`)
      if (r.finished) {
        finishRef.current = true
        setSessionDone(true)
        setMsg(r.rewardPoints > 0 ? `挑战完成，奖励 +${r.rewardPoints} 积分` : '今日已领过完整挑战奖励，本次仅为练习')
      }
      await reload()
      setLastCorrect(r.correct)
    } catch (e) { setFeedback(e instanceof Error ? e.message : '提交失败') } finally { setBusy(false) }
  }

  const next = () => {
    const doneIds = new Set([...ch.correctIds, ...ch.wrongIds])
    const nextIdx = ch.questionIds.findIndex((id) => !doneIds.has(id))
    if (nextIdx >= 0) { setIdx(nextIdx); setPicked([]); setTyped(''); setFeedback(''); setLastCorrect(null) }
    else setSessionDone(true)
  }

  const optionList = q ? (q.type === 'judge' ? [{ key: '对', label: '对', text: '正确' }, { key: '错', label: '错', text: '错误' }] : (q.options ?? []).map((o, i) => ({ key: String.fromCharCode(65 + i), label: String.fromCharCode(65 + i), text: o }))) : []

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onBack}><ChevronRight size={18} style={{ transform: 'rotate(180deg)' }} /> 返回冒险乐园</button>
      </div>
      <div className="page-header">
        <div><h1>每日挑战赛</h1><p className="subtitle">每天 10 道随机题 · 限时 3 分钟 · 连击越高得分越高</p></div>
      </div>

      {msg && <div className="reward-msg" role="status" style={{ marginBottom: 8 }}>{msg}</div>}

      {!ch.startedAt ? (
        <div className="card">
          <div className="adv-tile-title"><Swords size={16} /> 今日挑战说明</div>
          <ul className="adv-rule-list">
            <li>每天随机抽 {DAILY_CHALLENGE_SIZE} 道可自动判分的题（单选/多选/判断），同一天题目固定、不重复。</li>
            <li>限时 {DAILY_CHALLENGE_SECONDS / 60} 分钟；题目答完或超时结束挑战。</li>
            <li>连续答对累计连击：答对一题 +10 分，每连击 +2 分（最高 +18）；答错连击归零。</li>
            <li>完成全部 {DAILY_CHALLENGE_SIZE} 题奖励 +{DAILY_CHALLENGE_REWARD_POINTS} 积分，<b>每天只发一次</b>；之后重做只是练习，不再发奖。</li>
            <li>同一题重复提交不重复得分；奖励也受每日积分上限 100 分限制。</li>
          </ul>
          <div className="adv-stats" style={{ marginTop: 10 }}>
            <div className="adv-stat"><div className="v">{status.bestScore}</div><div className="l">历史最高分</div></div>
            <div className="adv-stat"><div className="v">{status.bestCombo}</div><div className="l">历史最高连击</div></div>
            <div className="adv-stat"><div className="v">{status.history.length}</div><div className="l">参与天数</div></div>
          </div>
          <div className="sheet-actions" style={{ marginTop: 12 }}>
            <button className="btn btn-primary btn-block" onClick={begin} disabled={busy}><Play size={16} /> 开始今日挑战</button>
          </div>
        </div>
      ) : (
        <>
          <div className="card adv-challenge-bar">
            <div className="chip"><Clock size={14} /> 剩余 {fmtTime(secondsLeft)}</div>
            <div className="chip blue">已答 {done}/{total}</div>
            <div className="chip orange">连击 ×{ch.combo}</div>
            <div className="chip">得分 {ch.score}</div>
          </div>
          <div className="progress"><div className="progress-bar" style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>

          {q && !finished ? (
            <div className="q-card" style={{ marginTop: 12 }}>
              <div className="q-head">
                <span className="chip blue">第 {idx + 1} / {total} 题</span>
                <span className="chip">{q.type === 'single' ? '单选题' : q.type === 'multiple' ? '多选题' : '判断题'}</span>
              </div>
              <h2 className="q-content">{q.content}</h2>
              {q.type === 'short' || q.type === 'fill' ? (
                <textarea className="textarea" rows={2} value={typed} onChange={(e) => setTyped(e.target.value)} disabled={lastCorrect !== null} placeholder="写下你的答案" />
              ) : (
                <div className="q-options" role={q.type === 'multiple' ? 'group' : 'radiogroup'}>
                  {optionList.map((o) => {
                    const sel = picked.includes(o.key)
                    const right = lastCorrect !== null && o.key === (q.correctAnswer)
                    return (
                      <button key={o.key} type="button" className={`option ${sel ? 'selected' : ''} ${lastCorrect !== null && right ? 'right' : ''}`} onClick={() => toggleOption(o.key)} disabled={lastCorrect !== null}>
                        <span className="opt-mark">{o.label}</span><span className="opt-text">{o.text}</span>
                      </button>
                    )
                  })}
                </div>
              )}
              {feedback && <div className={`result-box ${lastCorrect ? 'correct' : 'wrong'}`} style={{ marginTop: 10 }} role="status">{feedback}</div>}
              <div className="sheet-actions" style={{ marginTop: 12 }}>
                {lastCorrect === null ? (
                  <button className="btn btn-primary btn-block" onClick={submit} disabled={busy}>提交</button>
                ) : (
                  <button className="btn btn-primary btn-block" onClick={next} disabled={busy}>下一题</button>
                )}
              </div>
            </div>
          ) : (
            <div className="card" style={{ marginTop: 12 }}>
              <div className="summary-grid">
                <div><div className="v">{ch.score}</div><div className="l">挑战得分</div></div>
                <div><div className="v">{ch.correctIds.length}</div><div className="l">答对</div></div>
                <div><div className="v">{ch.wrongIds.length}</div><div className="l">答错</div></div>
                <div><div className="v">{ch.maxCombo}</div><div className="l">最高连击</div></div>
              </div>
              <p className="permission-hint" style={{ marginTop: 8 }}>
                {ch.rewardClaimed ? `今日已完成，${finished ? '奖励已发放' : ''}；重开只是练习，不再重复领奖。` : secondsLeft <= 0 ? '时间到，挑战已结束。未完成全部题目不发放完整奖励；可以重新挑战（当天仍可完成并领一次）。' : '挑战结束。'}
              </p>
              <div className="sheet-actions" style={{ marginTop: 10 }}>
                <button className="btn btn-secondary" onClick={begin} disabled={busy}><RefreshCw size={15} /> 再来一次（练习）</button>
              </div>
            </div>
          )}
        </>
      )}

      <div className="section-title"><span>挑战历史（{status.history.length} 天）</span><button className="link-btn" onClick={() => setHistoryOpen((v) => !v)}>{historyOpen ? '收起' : '展开'}</button></div>
      {historyOpen && (status.history.length === 0 ? (
        <div className="card muted center" style={{ padding: 14 }}>还没有挑战记录</div>
      ) : (
        <div className="list">
          {status.history.map((h) => (
            <div key={h.date} className="list-row">
              <span className="icon-badge purple"><Swords size={16} /></span>
              <div className="grow">
                <div className="title">{h.date} · 得分 {h.score} · 最高连击 {h.maxCombo}</div>
                <div className="sub">答对 {h.correctIds.length}/{h.questionIds.length} · {h.rewardClaimed ? '已领奖励' : '未完成'}</div>
              </div>
            </div>
          ))}
        </div>
      ))}
      <p className="permission-hint" style={{ marginTop: 10 }}>
        每日挑战奖励：完成全部 10 题 +{DAILY_CHALLENGE_REWARD_POINTS} 积分（每天仅一次，受每日积分上限约束）。重复挑战只是练习，不会重复发奖，也不会重复刷分。
      </p>
    </div>
  )
}
