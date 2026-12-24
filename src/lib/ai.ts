/** DeepSeek AI 调用（用户自己的 API Key，只保存在本机 localStorage，不随代码发布） */

export interface AiSettings {
  apiKey: string
  model: 'deepseek-chat' | 'deepseek-reasoner'
}

const STORAGE_KEY = 'gk-ai-settings'
const API_URL = 'https://api.deepseek.com/chat/completions'

export function loadAiSettings(): AiSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const j = JSON.parse(raw)
      return {
        apiKey: typeof j.apiKey === 'string' ? j.apiKey : '',
        model: j.model === 'deepseek-reasoner' ? 'deepseek-reasoner' : 'deepseek-chat',
      }
    }
  } catch {
    /* ignore */
  }
  return { apiKey: '', model: 'deepseek-chat' }
}

export function saveAiSettings(s: AiSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(s))
}

export function clearAiSettings(): void {
  localStorage.removeItem(STORAGE_KEY)
}

export async function callDeepSeek(
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  settings?: AiSettings,
  timeoutMs = 60000,
): Promise<string> {
  const s = settings ?? loadAiSettings()
  if (!s.apiKey.trim()) throw new Error('请先到「我的 → AI 设置」填写 DeepSeek API Key')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${s.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: s.model,
        messages,
        stream: false,
        temperature: 0.2,
      }),
      signal: ctrl.signal,
    })
    if (!res.ok) {
      let detail = ''
      try {
        const j = await res.json()
        detail = j?.error?.message ?? ''
      } catch {
        /* ignore */
      }
      if (res.status === 401) throw new Error('API Key 无效或已过期（401）')
      if (res.status === 402) throw new Error('账户余额不足（402）')
      if (res.status === 429) throw new Error('请求太频繁，请稍后再试（429）')
      throw new Error(`DeepSeek 请求失败：HTTP ${res.status}${detail ? ' ' + detail : ''}`)
    }
    const data = await res.json()
    const text = data?.choices?.[0]?.message?.content
    if (typeof text !== 'string' || !text.trim()) throw new Error('DeepSeek 返回内容为空')
    return text.trim()
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw new Error('AI 响应超时，请稍后再试')
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/** 让 AI 讲解一道题 */
export async function explainQuestion(input: {
  content: string
  type: string
  options: string[]
  correctAnswer: string
  explanation?: string
  userAnswer?: string
  isCorrect?: boolean | null
}): Promise<string> {
  const opts = input.options
    .map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`)
    .join('\n')
  const lines = [
    `题目：${input.content}`,
    opts ? `选项：\n${opts}` : '',
    `类型：${input.type}`,
    input.userAnswer ? `我的作答：${input.userAnswer}` : '',
    input.correctAnswer ? `标准答案：${input.correctAnswer}` : '这道题暂无标准答案，请分析并给出你的判断。',
    input.explanation ? `已有解析：${input.explanation}` : '',
  ].filter(Boolean)
  const messages = [
    {
      role: 'system' as const,
      content:
        '你是一位耐心的课程辅导老师。请用简体中文、面向初学者，简明地解释这道题：先给结论，再说明为什么正确选项对、其他选项错在哪。200 字以内，条理清楚，不要编造教材原文。',
    },
    { role: 'user' as const, content: lines.join('\n') },
  ]
  return callDeepSeek(messages)
}
