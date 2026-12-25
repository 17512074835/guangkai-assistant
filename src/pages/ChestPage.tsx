/** v1.4.0 每日宝箱页（独立路由 adventure/chest）：
 *  首页宝箱卡片、冒险 Hub 的「每日宝箱」入口都直达这里。
 *  - 显示今日状态：已开箱（奖励）/ 可开 / 未解锁（差签到、差有效答题数）
 *  - 未解锁时给出「去签到」「去刷题」直达按钮，不用在 Hub 里找
 *  - 开箱：原生弹层展示奖励；数据与旧版完全一致（openChest / getChestStatus）
 */
import { useEffect, useState } from 'react'
import { ArrowLeft, Gift, Sparkles, Play, CheckCircle2, Lock } from 'lucide-react'
import { back, navigate } from '../lib/router'
import { localDateStr } from '../db/reward'
import { getChestStatus, openChest, CHEST_REQUIRED_ANSWERS, RARITY_LABELS } from '../db/adventure'
import type { ChestStatus } from '../db/adventure'

export function ChestPage({ notify }: { notify: (m: string) => void }) {
  const [status, setStatus] = useState<ChestStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [anim, setAnim] = useState<{ open: boolean; reward?: { name: string; rarity: string } }>({ open: false })
  const today = localDateStr()

  const reload = async () => { setStatus(await getChestStatus(today)) }
  useEffect(() => { void reload() }, [today])

  const doOpen = async () => {
    if (busy || !status) return
    setBusy(true); setMsg('')
    try {
      const r = await openChest()
      setAnim({ open: true, reward: { name: r.reward.name, rarity: r.reward.rarity } })
      setMsg(r.message)
      notify(r.message)
      await reload()
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '开箱失败')
    } finally { setBusy(false) }
  }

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

  if (!status) return <div className="page"><div className="sub-top"><button className="back-btn" onClick={() => back()}><ArrowLeft size={17} /> 返回</button><div className="grow"><h1>每日宝箱</h1></div></div><div className="card muted center">加载中…</div></div>

  const needCheckin = status.reasons.some((r) => r.includes('签到'))
  const needAnswers = status.progressAnswers < CHEST_REQUIRED_ANSWERS

  return (
    <div className="page">
      <div className="sub-top">
        <button className="back-btn" onClick={() => back()} aria-label="返回"><ArrowLeft size={17} /> 返回</button>
        <div className="grow"><h1>每日宝箱</h1><p className="subtitle">签到 + 完成今日有效答题即可开箱，每天一次</p></div>
      </div>

      {msg && <div className="reward-msg" role="status" style={{ marginBottom: 8 }}>{msg}</div>}

      <div className="card adv-tile">
        <div className="adv-tile-title"><Gift size={16} /> 今日宝箱</div>
        {status.claimed ? (
          <div className="adv-tile-body adv-done">
            <span className="adv-chest-svg opened">🎁</span>
            <div>今日已开箱</div>
            <div className="adv-tile-sub">{status.record?.reward.name} · 明天再来</div>
          </div>
        ) : (
          <>
            <div className="adv-tile-body">
              <span className={`adv-chest-svg ${status.available ? 'ready' : ''}`}>🎁</span>
              {status.available && <span className="adv-chest-glow" />}
              <div>{status.available ? '宝箱可以开了！' : '完成今日任务解锁'}</div>
              <div className="adv-tile-sub">今日有效答题 {status.progressAnswers}/{CHEST_REQUIRED_ANSWERS}{status.reasons.length ? ' · ' + status.reasons.join('，') : ''}</div>
            </div>
            <div className="reward-progress" style={{ marginTop: 8 }}>
              <div className="reward-progress-bar" style={{ width: `${Math.min(100, Math.round((status.progressAnswers / CHEST_REQUIRED_ANSWERS) * 100))}%` }} />
            </div>
            {status.available ? (
              <button className="btn btn-primary btn-block" style={{ marginTop: 10 }} onClick={doOpen} disabled={busy}>
                <Sparkles size={15} /> {busy ? '开箱中…' : '开启宝箱'}
              </button>
            ) : (
              <div className="sheet-actions" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                {needCheckin && <button className="btn btn-secondary" onClick={doCheckin} disabled={busy}><CheckCircle2 size={15} /> 去签到</button>}
                {needAnswers && <button className="btn btn-primary" onClick={() => navigate('learn/practice')}><Play size={15} /> 去刷题（还差 {CHEST_REQUIRED_ANSWERS - status.progressAnswers} 题）</button>}
              </div>
            )}
          </>
        )}
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <div className="adv-tile-title"><Lock size={15} /> 解锁规则</div>
        <ul className="adv-rule-list">
          <li>今日签到一次（+5 积分）</li>
          <li>今日完成 {CHEST_REQUIRED_ANSWERS} 道有效答题</li>
          <li>两项都满足后即可开箱；奖励真实写入积分/装扮/皮肤，每天只能开一次</li>
        </ul>
      </div>

      {anim.open && anim.reward && (
        <div className="overlay" onClick={() => setAnim({ open: false })} role="presentation">
          <div className="sheet adv-chest-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="宝箱奖励">
            <div className={`adv-chest-reveal rarity-${anim.reward.rarity}`}>
              <span className="adv-chest-emoji">🎁</span>
              <div className="adv-chest-rarity">{RARITY_LABELS[anim.reward.rarity as keyof typeof RARITY_LABELS]}</div>
              <div className="adv-chest-name">{anim.reward.name}</div>
              <div className="adv-tile-sub">奖励已保存到你的数据中</div>
            </div>
            <div className="sheet-actions"><button className="btn btn-primary btn-block" onClick={() => setAnim({ open: false })}>收下奖励</button></div>
          </div>
        </div>
      )}
    </div>
  )
}
