/** v1.2.2 宠物家园：原创卡通形象（猫/狗/兔/狐/熊/龙 + 历史形象）· 上传自定义宠物图 · 简单绘画（画笔/颜色/橡皮/撤销/保存）· 动作（待机/开心/睡觉/进食/升级）
 *  所有外观只写 pets.artSpecies/customArt，不改 exp / stage / species 等成长数据。 */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ChevronRight, Lock, CheckCircle2, Sparkles, RotateCcw, Upload, Brush, Eraser, Undo2, Trash2, Save, Pencil, Image as ImageIcon, X,
} from 'lucide-react'
import {
  getPetView, renamePet, interactPet, equipPetSkin, switchPetSpecies, setPetArt, setPetCustomArt, PET_ACTION_BY_INTERACTION,
  PET_SPECIES, PET_SKINS, PET_ART_SPECIES, PET_INTERACTIONS, PET_STAGES,
} from '../db/adventure'
import type { PetView } from '../db/adventure'
import { PetArt, PET_ACTION_LABELS, type PetAction } from '../components/PetArt'
import { compressBackground } from '../lib/customize'

const PAINT_COLORS = ['#3b2b22', '#ef4444', '#f97316', '#f59e0b', '#22c55e', '#0ea5e9', '#6366f1', '#ec4899', '#ffffff']

/** 宠物当前展示（自定义图片优先，其次卡通形象） */
export function PetVisual({ view, action, size, still }: { view: PetView; action?: PetAction; size: number; still?: boolean }) {
  const act = action ?? 'idle'
  if (view.customArt) {
    return <img src={view.customArt} alt="自定义宠物" className={`gk-pet-img is-${act} ${still ? 'still' : ''}`} style={{ width: size, height: size, objectFit: 'contain' }} />
  }
  return <PetArt species={view.artSpecies ?? 'cat'} stage={view.stage.stage} skin={view.pet.skin} action={act} size={size} still={still} title={`${view.pet.name}（${view.stage.name}）`} />
}

/** 简单绘画板：画笔 / 颜色 / 粗细 / 橡皮擦 / 撤销 / 清空 / 保存为宠物图片 */
function PetPaint({ initial, onSave, onClose }: { initial?: string; onSave: (dataUrl: string) => Promise<void>; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [color, setColor] = useState('#3b2b22')
  const [size, setSize] = useState(10)
  const [eraser, setEraser] = useState(false)
  const [undoStack, setUndoStack] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const drawing = useRef(false)
  const last = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const g = c.getContext('2d')!
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, c.width, c.height)
    if (initial) {
      const img = new Image()
      img.onload = () => { g.drawImage(img, 0, 0, c.width, c.height) }
      img.src = initial
    }
  }, [initial])

  const pos = (e: React.PointerEvent) => {
    const c = canvasRef.current!
    const r = c.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height }
  }

  const snapshot = () => {
    const c = canvasRef.current!
    setUndoStack((s) => [...s.slice(-19), c.toDataURL('image/png')])
  }

  const down = (e: React.PointerEvent) => {
    e.preventDefault()
    const c = canvasRef.current!
    c.setPointerCapture(e.pointerId)
    snapshot()
    drawing.current = true
    last.current = pos(e)
    // 点一下也画一个点
    const g = c.getContext('2d')!
    g.strokeStyle = eraser ? '#ffffff' : color
    g.lineWidth = size
    g.lineCap = 'round'; g.lineJoin = 'round'
    g.beginPath(); g.arc(last.current.x, last.current.y, size / 2, 0, Math.PI * 2); g.fillStyle = g.strokeStyle; g.fill()
  }
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return
    const p = pos(e)
    const c = canvasRef.current!
    const g = c.getContext('2d')!
    g.strokeStyle = eraser ? '#ffffff' : color
    g.lineWidth = size
    g.lineCap = 'round'; g.lineJoin = 'round'
    g.beginPath(); g.moveTo(last.current!.x, last.current!.y); g.lineTo(p.x, p.y); g.stroke()
    last.current = p
  }
  const up = () => { drawing.current = false; last.current = null }

  const undo = () => {
    const stack = [...undoStack]
    const prev = stack.pop()
    setUndoStack(stack)
    const c = canvasRef.current!
    const g = c.getContext('2d')!
    if (!prev) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); return }
    const img = new Image()
    img.onload = () => { g.clearRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0) }
    img.src = prev
  }
  const clear = () => {
    snapshot()
    const c = canvasRef.current!
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  }
  const save = async () => {
    if (busy) return
    setBusy(true)
    try { await onSave(canvasRef.current!.toDataURL('image/png')) } finally { setBusy(false) }
  }

  return (
    <div className="sheet-overlay" role="dialog" aria-label="宠物绘画板" onClick={onClose}>
      <div className="sheet paint-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <b><Brush size={16} /> 画一只你的宠物</b>
          <button className="icon-btn" onClick={onClose} aria-label="关闭绘画板"><X size={18} /></button>
        </div>
        <div className="paint-wrap">
          <canvas ref={canvasRef} width={512} height={512} aria-label="宠物绘画画布" className="paint-canvas" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        </div>
        <div className="paint-colors">
          {PAINT_COLORS.map((c) => (
            <button key={c} className={`paint-color ${!eraser && color === c ? 'active' : ''}`} style={{ background: c }} onClick={() => { setColor(c); setEraser(false) }} aria-label={`颜色 ${c}`} />
          ))}
        </div>
        <div className="paint-row">
          <label className="paint-size">粗细 <input type="range" min={2} max={36} value={size} onChange={(e) => setSize(Number(e.target.value))} /></label>
          <button className={`btn btn-sm ${eraser ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setEraser((v) => !v)}><Eraser size={14} /> 橡皮擦</button>
        </div>
        <div className="paint-actions">
          <button className="btn btn-secondary btn-sm" onClick={undo} disabled={undoStack.length === 0}><Undo2 size={14} /> 撤销</button>
          <button className="btn btn-secondary btn-sm" onClick={clear}><Trash2 size={14} /> 清空</button>
          <button className="btn btn-primary btn-sm" onClick={() => { void save() }} disabled={busy}><Save size={14} /> {busy ? '保存中…' : '保存为宠物'}</button>
        </div>
        <p className="permission-hint">从空白或当前宠物图开始画；保存后会替换宠物展示图（可随时清除、恢复卡通形象）。不会改动等级、经验与成长数据。</p>
      </div>
    </div>
  )
}

export function PetPage({ onBack }: { onBack: () => void }) {
  const [view, setView] = useState<PetView | null>(null)
  const [nameInput, setNameInput] = useState('')
  const [editingName, setEditingName] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [action, setAction] = useState<PetAction>('idle')
  const [evolve, setEvolve] = useState<{ from: string; to: string; view: PetView } | null>(null)
  const [paintOpen, setPaintOpen] = useState(false)
  const [tab, setTab] = useState<'look' | 'skin'>('look')
  const [reduced, setReduced] = useState(false)
  const lastStageRef = useRef<number>(-1)
  const fileRef = useRef<HTMLInputElement>(null)

  const reload = useCallback(async () => { const v = await getPetView(); setView(v); setNameInput(v.pet.name); return v }, [])
  useEffect(() => { void reload() }, [reload])
  useEffect(() => {
    try { setReduced(!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) } catch { /* ignore */ }
  }, [])

  // 阶段变化 → 进化庆祝
  useEffect(() => {
    if (!view) return
    const cur = view.stage.stage
    if (lastStageRef.current >= 0 && cur > lastStageRef.current) {
      const names = ['幼崽', '少年', '青年', '成年']
      setEvolve({ from: names[lastStageRef.current] ?? '', to: view.stage.name, view })
      setAction('levelup')
      window.setTimeout(() => setAction('idle'), 3200)
    }
    lastStageRef.current = cur
  }, [view])

  // 动作自动回到待机
  useEffect(() => {
    if (action === 'idle') return
    const t = window.setTimeout(() => setAction('idle'), 2600)
    return () => window.clearTimeout(t)
  }, [action])

  if (!view) return <div className="page"><div className="card muted center">加载中…</div></div>
  const st = view.stage
  const pet = view.pet
  const unlockedSkins = pet.unlockedSkins ?? []
  const skinDef = PET_SKINS.find((s) => s.id === pet.skin) ?? PET_SKINS[0]

  const saveName = async () => {
    if (busy) return
    setBusy(true); setMsg('')
    try { const p = await renamePet(nameInput); setMsg(`名字已改为「${p.name}」`); setEditingName(false); await reload() }
    catch (e) { setMsg(e instanceof Error ? e.message : '改名失败') } finally { setBusy(false) }
  }
  const doInteract = async (id: string) => {
    if (busy) return
    setBusy(true); setMsg('')
    try {
      const r = await interactPet(id)
      setMsg(`${r.pet.name}：${r.reply}`)
      const act = (PET_ACTION_BY_INTERACTION as Record<string, PetAction>)[id] ?? 'happy'
      setAction(act)
      await reload()
    } catch (e) { setMsg(e instanceof Error ? e.message : '互动失败') } finally { setBusy(false) }
  }
  const doSwitchSpecies = async (sp: typeof pet.species) => {
    if (busy) return
    setBusy(true); setMsg('')
    try { const p = await switchPetSpecies(sp); setMsg(`已切换为「${PET_SPECIES[p.species].name}」`); await reload() }
    catch (e) { setMsg(e instanceof Error ? e.message : '切换失败') } finally { setBusy(false) }
  }
  const chooseArt = async (id: string) => {
    if (busy) return
    setBusy(true); setMsg('')
    try {
      // 选择卡通形象会清掉自定义图片（自定义图优先显示，不清会看不到）
      await setPetArt(id); if (pet.customArt) await setPetCustomArt(null)
      setAction('happy')
      setMsg(`已换成「${PET_ART_SPECIES.find((s) => s.id === id)?.name ?? PET_SPECIES[id as keyof typeof PET_SPECIES]?.name ?? id}」`)
      await reload()
    } catch (e) { setMsg(e instanceof Error ? e.message : '更换形象失败') } finally { setBusy(false) }
  }
  const uploadImage = async (file: File | null) => {
    if (!file) return
    setBusy(true); setMsg('')
    try {
      if (file.size > 3_000_000) throw new Error('图片太大，请换一张 3MB 以内的图片')
      const url = await compressBackground(file, 512)
      await setPetCustomArt(url)
      setAction('happy')
      setMsg('已上传自定义宠物图片（只改外观，成长数据不变）')
      await reload()
    } catch (e) { setMsg(e instanceof Error ? e.message : '上传失败') } finally { setBusy(false) }
  }
  const savePaint = async (dataUrl: string) => {
    try {
      await setPetCustomArt(dataUrl)
      setPaintOpen(false); setMsg('画好啦！已保存为你的宠物形象'); setAction('happy'); await reload()
    } catch (e) { setMsg(e instanceof Error ? e.message : '保存失败') }
  }
  const clearCustom = async () => {
    if (busy) return
    setBusy(true); setMsg('')
    try { await setPetCustomArt(null); setMsg('已清除自定义图片，恢复卡通形象'); await reload() }
    catch (e) { setMsg(e instanceof Error ? e.message : '清除失败') } finally { setBusy(false) }
  }
  const equipSkin = async (skinId: string) => {
    if (busy) return
    setBusy(true); setMsg('')
    try { await equipPetSkin(skinId); setMsg('已换上新皮肤'); await reload() }
    catch (e) { setMsg(e instanceof Error ? e.message : '换肤失败') } finally { setBusy(false) }
  }
  const expState = STAGE_EMOJI(st.stage)

  return (
    <div className="page">
      {evolve && (
        <div className="adv-evolve-overlay" role="dialog" aria-label="宠物进化" onClick={() => setEvolve(null)}>
          <div className="rays" />
          <div className="glow"><PetVisual view={evolve.view} action="levelup" size={150} still={reduced} /></div>
          <div className="t1">进化成功！{evolve.to}</div>
          <div className="t2">{pet.name} 从「{evolve.from}」成长到了「{evolve.to}」</div>
          <button className="btn btn-primary" onClick={(e) => { e.stopPropagation(); setEvolve(null) }}>太棒了</button>
        </div>
      )}
      {paintOpen && <PetPaint initial={pet.customArt} onSave={savePaint} onClose={() => setPaintOpen(false)} />}

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onBack}><ChevronRight size={18} style={{ transform: 'rotate(180deg)' }} /> 返回冒险乐园</button>
      </div>
      <div className="page-header">
        <div><h1>我的学习宠物</h1><p className="subtitle">原创卡通形象 · 一起学习一起成长，不会死亡、不会掉级</p></div>
      </div>

      {msg && <div className="reward-msg" role="status" style={{ marginBottom: 8 }}>{msg}</div>}

      <div className={`card adv-pet-stage pet-v2 ${view.mood === 'miss-you' ? 'miss' : ''}`}>
        <div className="pet-stage-hero">
          <div className="pet-figure">
            <PetVisual view={view} action={action} size={168} still={reduced} />
          </div>
          <div className="pet-hero-side">
            <div className="adv-pet-name-row" style={{ justifyContent: 'flex-start' }}>
              {editingName ? (
                <div className="sheet-actions" style={{ justifyContent: 'flex-start' }}>
                  <input className="input" style={{ maxWidth: 150 }} value={nameInput} onChange={(e) => setNameInput(e.target.value)} maxLength={12} aria-label="宠物名字" />
                  <button className="btn btn-primary btn-sm" onClick={saveName} disabled={busy}>保存</button>
                  <button className="btn btn-secondary btn-sm" onClick={() => { setEditingName(false); setNameInput(pet.name) }}>取消</button>
                </div>
              ) : (
                <button className="link-btn pet-name-btn" onClick={() => setEditingName(true)} title="点击改名">
                  {pet.name} <span className="chip orange">{st.name}</span>
                </button>
              )}
            </div>
            <div className="adv-pet-mood pet-mood-line">{view.moodText}</div>
            <div className="pet-action-chips" role="group" aria-label="宠物动作">
              {(['idle', 'happy', 'sleep', 'eat', 'levelup'] as PetAction[]).map((a) => (
                <button key={a} className={`chip ${action === a ? 'blue' : ''}`} onClick={() => setAction(a)}>{PET_ACTION_LABELS[a]}</button>
              ))}
            </div>
            <div className="pet-action-hint">动作：{PET_ACTION_LABELS[action]} · {view.customArt ? '自定义图片' : `卡通形象：${PET_ART_SPECIES.find((s) => s.id === view.artSpecies)?.name ?? PET_SPECIES[pet.species]?.name ?? '团子'}`}</div>
          </div>
        </div>
        <div className="reward-progress" style={{ marginTop: 12 }}>
          <div className="reward-progress-bar" style={{ width: `${Math.round(st.progress * 100)}%` }} />
        </div>
        <div className="reward-progress-text" style={{ textAlign: 'center' }}>
          {st.next ? <>成长经验 {pet.exp} / {st.next.minExp} · 再获得 {st.next.minExp - pet.exp} 经验进化到「{st.next.name}」</> : <>成长经验 {pet.exp} · 已达到最高阶段「成年」</>}
        </div>
        <div className="adv-stages">
          {PET_STAGES.map((s) => (
            <div key={s.stage} className={`adv-stage-item ${st.stage >= s.stage ? 'reached' : ''}`}>
              <span className="stage-dot-num">{s.stage + 1}</span><span>{s.name}</span><span className="adv-stage-exp">{s.minExp}+</span>
            </div>
          ))}
        </div>
        <div className="adv-pet-info-line">互动 {pet.interactions} 次 · 已解锁皮肤 {unlockedSkins.length} 个 · 今日成长经验 {pet.growth?.earnedToday ?? 0}/60（同一题每天只加一次）</div>
      </div>

      <div className="section-title"><span>互动</span><span className="tag-note">只加互动次数；成长数据不变</span></div>
      <div className="adv-interactions">
        {PET_INTERACTIONS.map((a) => (
          <button key={a.id} className="adv-interaction" onClick={() => doInteract(a.id)} disabled={busy}>
            <span style={{ fontSize: 20 }}>{a.emoji}</span><span>{a.label}</span>
          </button>
        ))}
      </div>

      <div className="section-title"><span>宠物形象</span></div>
      <div className="set-seg pet-tabs">
        <button className={tab === 'look' ? 'active' : ''} onClick={() => setTab('look')}><Sparkles size={14} /> 卡通形象 / 自定义</button>
        <button className={tab === 'skin' ? 'active' : ''} onClick={() => setTab('skin')}><ImageIcon size={14} /> 皮肤与进化</button>
      </div>

      {tab === 'look' && (
        <>
          <div className="list pet-art-list">
            {PET_ART_SPECIES.map((s) => {
              const active = !pet.customArt && (view.artSpecies === s.id)
              return (
                <button key={s.id} className={`pet-art-item ${active ? 'active' : ''}`} onClick={() => chooseArt(s.id)} disabled={busy}>
                  <span className="pet-art-thumb"><PetArt species={s.id} stage={st.stage} size={64} still /></span>
                  <span className="grow"><b>{s.name}</b><small>{s.desc}</small></span>
                  {active ? <CheckCircle2 size={18} className="pet-art-check" /> : null}
                </button>
              )
            })}
          </div>
          <div className="card" style={{ marginTop: 10 }}>
            <div className="stat-block-title"><ImageIcon size={15} /> 自定义宠物图片</div>
            <p className="permission-hint">上传自己的宠物照片，或直接用下面的画板画一只。自定义图片优先显示；清除后回到卡通形象。</p>
            <div className="sheet-actions" style={{ flexWrap: 'wrap' }}>
              <button className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()} disabled={busy}><Upload size={14} /> 上传图片</button>
              <button className="btn btn-primary btn-sm" onClick={() => { setTab('look'); setPaintOpen(true) }} disabled={busy}><Brush size={14} /> 画一只宠物</button>
              {pet.customArt && <button className="btn btn-secondary btn-sm" onClick={() => { void clearCustom() }} disabled={busy}><Trash2 size={14} /> 清除自定义</button>}
            </div>
            <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { void uploadImage(e.target.files?.[0] ?? null); e.target.value = '' }} />
          </div>
        </>
      )}

      {tab === 'skin' && (
        <>
          <div className="section-title" style={{ marginTop: 10 }}><span>选择宠物（进化或解锁）</span></div>
          <div className="list">
            {(Object.keys(PET_SPECIES) as (keyof typeof PET_SPECIES)[]).map((sp) => {
              const info = PET_SPECIES[sp]
              const active = pet.species === sp
              return (
                <button key={sp} className="list-row" onClick={() => doSwitchSpecies(sp)}>
                  <span className="icon-badge orange"><PetArt species={sp} stage={st.stage} size={30} still /></span>
                  <div className="grow"><div className="title">{info.name} {active && <span className="chip green">当前</span>}</div><div className="sub">{info.desc} · {info.unlock}</div></div>
                  {!active && <span className="link-btn">切换</span>}
                </button>
              )
            })}
          </div>
          <div className="section-title"><span>皮肤与外观（部分通过开宝箱 / 学习解锁）</span></div>
          <div className="adv-skins">
            {PET_SKINS.map((s) => {
              const owned = unlockedSkins.includes(s.id)
              const active = pet.skin === s.id
              return (
                <div key={s.id} className={`adv-skin ${owned ? '' : 'locked'} ${active ? 'active' : ''}`}>
                  <div className="adv-skin-emoji"><PetArt species={s.species} stage={st.stage} skin={s.id} size={48} still /></div>
                  <div className="adv-skin-name">{s.name}</div>
                  <div className="adv-skin-desc">{s.desc}</div>
                  <div className="adv-skin-unlock">{owned ? (active ? '正在使用' : '已解锁') : s.unlock === 'chest' ? '每日宝箱概率掉落' : s.unlock === 'stage' ? `宠物达到「${PET_STAGES.find((x) => x.stage === s.stage)?.name}」解锁` : s.unlock === 'course' ? '完成任意一门课程解锁' : '未解锁'}</div>
                  <button className="btn btn-sm btn-secondary" disabled={!owned || active || busy} onClick={() => equipSkin(s.id)}>
                    {active ? '已装备' : owned ? '装备' : <><Lock size={12} /> 未解锁</>}
                  </button>
                </div>
              )
            })}
          </div>
        </>
      )}

      <p className="permission-hint" style={{ marginTop: 12 }}>
        成长经验获取：完成有效答题 +2（每天最多 60 经验，同一题当天只算一次）、错题复习 +3、每日签到 +3。宠物成熟后会自动进化；更换形象、上传图片或绘画只改外观，不会重置等级、经验与阶段。
      </p>
      {void expState}{void skinDef}
    </div>
  )
}

function STAGE_EMOJI(stage: number): string {
  return stage === 0 ? '🥚' : stage === 1 ? '🐣' : stage === 2 ? '🐉' : '🐦'
}

void RotateCcw; void Pencil
