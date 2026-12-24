/** 刷题页「题目有问题？」即时纠错面板：提交反馈到本地数据库（不修改题库），保存后进入审核流程 */
import { useState } from 'react'
import { X, Send, CheckCircle2 } from 'lucide-react'
import { addFeedback } from '../db/quality'
import { FEEDBACK_LABELS, type FeedbackType } from '../db/quality-types'
import type { Question } from '../db/types'

const TYPES: FeedbackType[] = ['stem-wrong', 'options-incomplete', 'options-wrong', 'answer-wrong', 'explain-wrong', 'duplicate', 'unclear', 'other']

export function FeedbackSheet({ question, onClose }: { question: Question; onClose: () => void }) {
  const [type, setType] = useState<FeedbackType>('answer-wrong')
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')

  const submit = async () => {
    if (saving) return
    setSaving(true); setError('')
    try {
      await addFeedback({ questionId: question.id, courseId: question.courseId, type, content })
      setDone(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : '提交失败')
    } finally { setSaving(false) }
  }

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="题目反馈" style={{ maxWidth: 560 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>题目有问题？</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
        {done ? (
          <div style={{ textAlign: 'center', padding: '18px 0' }}>
            <CheckCircle2 size={40} style={{ color: 'var(--green)' }} />
            <h3 style={{ margin: '8px 0 4px' }}>反馈已提交</h3>
            <p className="permission-hint">你的反馈已保存在本机，并进入«题库质量管理»的待处理列表。系统不会根据反馈自动修改题目，需在题库管理中人工处理。</p>
            <div className="sheet-actions"><button className="btn btn-primary" onClick={onClose}>好的</button></div>
          </div>
        ) : (
          <>
            <p className="sheet-sub">选择问题类型，可补充说明。反馈只记录问题，不会直接改动题库；可在「我的 → 题库质量管理 → 用户反馈」里查看处理。</p>
            <div className="fb-types" role="group" aria-label="问题类型">
              {TYPES.map((t) => (
                <button key={t} className={`fb-type ${type === t ? 'active' : ''}`} onClick={() => setType(t)}>{FEEDBACK_LABELS[t]}</button>
              ))}
            </div>
            <textarea className="textarea" rows={3} value={content} onChange={(e) => setContent(e.target.value)} maxLength={800} placeholder="补充说明（可选）：比如「选项被截断了」「答案应该是 C」…" aria-label="补充说明" />
            {error && <div className="form-error" role="alert">{error}</div>}
            <div className="sheet-actions">
              <button className="btn btn-secondary" onClick={onClose}>取消</button>
              <button className="btn btn-primary" onClick={submit} disabled={saving}><Send size={15} /> {saving ? '提交中…' : '提交反馈'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
