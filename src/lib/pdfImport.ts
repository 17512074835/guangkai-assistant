/** PDF 题库文本解析：把从 PDF 提取的文字解析成结构化题目（纯函数，便于测试） */
import type { QuestionType, VerificationStatus } from '../db/types'

export interface ParsedQuestion {
  /** 在文件内的序号（从 1 开始） */
  index: number
  /** 文本中显示的题号 */
  number: number
  type: QuestionType
  content: string
  options: string[]
  correctAnswer: string
  explanation: string
  source: string
  verificationStatus: VerificationStatus
  /** 原始文本块，便于用户核对 */
  raw: string
  /** 解析中发现的问题（不会阻止导入，导入后标为待核实） */
  issues: string[]
}

const SECTION_TYPES: { re: RegExp; type: QuestionType }[] = [
  { re: /单项选择题|单选题|单项选择/, type: 'single' },
  { re: /多项选择题|多选题|多项选择/, type: 'multiple' },
  { re: /判断题|是非题/, type: 'judge' },
  { re: /填空题/, type: 'fill' },
  { re: /简答题|问答题|论述题|分析题/, type: 'short' },
]

const SECTION_HEADER_RE = /^\s*(?:第[一二三四五六七八九十\d]+部分|[一二三四五六七八九十]+[、.．]|#{1,3}\s*)?\s*(单项选择题|单选题|多项选择题|多选题|判断题|是非题|填空题|简答题|问答题|论述题|分析题)\s*(?:[（(]?\s*共\s*\d+\s*题\s*[）)]?)?\s*(?:[（(][^（）()]{1,12}[）)])?\s*$/

const QUESTION_START_RE = /^\s*(\d{1,3})\s*[.．、]\s*(.*)$/
const OPTION_LINE_RE = /^\s*([A-Ha-h])\s*[.．、:：]\s*(.*)$/
/** 合并题库 PDF 里的题型标签行，例如 〔选择〕〔判断〕〔选择｜第一次测试〕 */
const TAG_LINE_RE = /^〔[^〔〕]{1,20}〕$/

function normSpace(s: string): string {
  return s.replace(/\u00a0|\u3000/g, ' ').replace(/[ \t]+/g, ' ').trim()
}

/** 从轻微糊在一起的文本里为行尾/中间的多选项切开：A．xx B．xx C．xx */
function splitInlineOptions(line: string): string[] | null {
  const re = /(?:^|\s)([A-H])\s*[.．、]\s*/g
  const marks: { letter: string; start: number; end: number }[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(line))) {
    marks.push({ letter: m[1], start: m.index, end: re.lastIndex })
  }
  if (marks.length < 2) return null
  // 至少两个连续的字母（A、B 或 A、B、C）
  let consecutive = 0
  for (let i = 0; i < marks.length; i++) {
    const prev = i > 0 ? marks[i - 1].letter.charCodeAt(0) : -2
    if (marks[i].letter.charCodeAt(0) === prev + 1) consecutive++
  }
  if (consecutive < 1) return null
  const out: string[] = []
  for (let i = 0; i < marks.length; i++) {
    const end = i + 1 < marks.length ? marks[i + 1].start : line.length
    out.push(normSpace(line.slice(marks[i].end, end)))
  }
  return out
}

function detectSections(text: string): { line: string; type: QuestionType | null }[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((l) => normSpace(l))
  const out: { line: string; type: QuestionType | null }[] = []
  let currentType: QuestionType | null = null
  for (const raw of lines) {
    if (!raw) continue
    const m = SECTION_HEADER_RE.exec(raw)
    if (m) {
      const sec = m[1]
      const found = SECTION_TYPES.find((s) => s.re.test(sec))
      if (found) currentType = found.type
      out.push({ line: '', type: currentType })
      continue
    }
    out.push({ line: raw, type: currentType })
  }
  return out
}

function cleanAnswer(raw: string): { letter: string; text: string } | null {
  let a = normSpace(raw)
  if (!a) return null
  // 形如 "A、C" / "AC" / "A,C" 等多选答案（先于单选匹配）
  let m = /^([A-H](?:\s*[、,，]?\s*[A-H])+)\s*(?:[（(](.*)[）)])?$/.exec(a)
  if (m) {
    const letters = (m[1].toUpperCase().match(/[A-H]/g) ?? []).join('')
    return { letter: letters, text: normSpace(m[2] ?? '') }
  }
  // 形如 "C（分销渠道调查）" / "B. 销售商品、提供服务" / "D" / "b. 以上都对"（小写字母也可）
  // 字母后面必须是点、括号、空白或结尾，避免把 "Electronic Commerce" 误当成字母 E
  m = /^([A-Ha-h])(?:\s*[.．、]\s*(.*)|\s*[（(](.*)[）)]|\s*$)/.exec(a)
  if (m) {
    return { letter: m[1].toUpperCase(), text: normSpace(m[2] ?? m[3] ?? '') }
  }
  return { letter: '', text: a }
}

export function parseQuestionsFromText(text: string, sourceName = ''): ParsedQuestion[] {
  // 去掉文末的「答案速查」附录整段（数字+答案的表格，不是题目），只保留正文
  let body = text
  const quickIdx = text.search(/\n\s*答案速查\s*\n/)
  if (quickIdx > 0) body = text.slice(0, quickIdx)
  const sections = detectSections(body)
  // 合并成题目块
  interface Block {
    number: number
    type: QuestionType | null
    lines: string[]
  }
  const blocks: Block[] = []
  let cur: Block | null = null
  for (const { line, type } of sections) {
    if (!line) {
      // 章节标题：遇到新章节后，题目编号通常重新从 1 开始
      if (cur) {
        blocks.push(cur)
        cur = null
      }
      continue
    }
    const qm = QUESTION_START_RE.exec(line)
    if (qm) {
      const num = parseInt(qm[1], 10)
      const rest = qm[2] ?? ''
      const looksLikeOption = OPTION_LINE_RE.test(line)
      const prevNum: number = cur ? cur.number : 0
      // 新题判定：没有当前块；题号正好接上一题 +1；或上一题已经有答案（新章节/重新编号）
      const curHasAnswer = cur ? cur.lines.some((l) => /^(?:【\s*答案|正确答案|参考答案|答案\s*[：:])/.test(normSpace(l))) : false
      const newQuestion =
        cur === null ||
        num === prevNum + 1 ||
        (num <= prevNum && curHasAnswer)
      // 题号单独占一行（如 "11." 换行后才是题干）也算新题
      if (!looksLikeOption && newQuestion && (rest.length > 0 || curHasAnswer)) {
        if (cur) blocks.push(cur)
        cur = { number: num, type: type, lines: rest.length > 0 ? [rest] : [] }
        continue
      }
    }
    if (cur) cur.lines.push(line)
  }
  if (cur) blocks.push(cur)

  const out: ParsedQuestion[] = []
  let idx = 0
  for (const b of blocks) {
    idx++
    // 跳过明显的页眉页脚残留块
    if (b.lines.length === 0) continue
    const issues: string[] = []
    const options: string[] = []
    let stemLines: string[] = []
    let answerLine = ''
    let explainLines: string[] = []
    const pointLines: string[] = []
    let mode: 'stem' | 'option' | 'answer' | 'explain' | 'point' = 'stem'
    let lastOptionLetter = ''

    for (const rawLine of b.lines) {
      const line = normSpace(rawLine)
      if (!line) continue
      // 页眉/页脚：单独出现的文件名、页码
      if (/^第\s*\d+\s*页/.test(line) || /^\d+\s*\/\s*\d+$/.test(line)) continue
      // 合并题库 PDF 的题型标签行：〔选择〕〔判断｜第一次测试〕，不进入题干
      if (TAG_LINE_RE.test(line)) {
        if (mode === 'stem' || mode === 'option') {
          const tag = /〔([^｜|〕]+)/.exec(line)?.[1] ?? ''
          if (/选择/.test(tag)) b.type = b.type ?? 'single'
          else if (/判断/.test(tag)) b.type = 'judge'
          else if (/简答|问答|论述/.test(tag)) b.type = 'short'
          else if (/填空/.test(tag)) b.type = 'fill'
        }
        continue
      }

      const em = /^\s*(?:【\s*答案\s*】|正确答案\s*(?:是)?\s*[：:]?|参考答案\s*[：:]?|答案\s*[：:])\s*(.*)$/.exec(line)
      if (em) {
        answerLine = normSpace(em[1])
        mode = 'answer'
        continue
      }
      const xm = /^\s*(?:【讲解】|【解析】|讲解\s*[：:]|解析\s*[：:]|答案解析\s*[：:])\s*(.*)$/.exec(line)
      if (xm) {
        explainLines.push(normSpace(xm[1]))
        mode = 'explain'
        continue
      }
      const pm = /^\s*【考点】\s*(.*)$/.exec(line)
      if (pm) {
        pointLines.push(normSpace(pm[1]))
        mode = 'point'
        continue
      }

      if (mode === 'answer' || mode === 'explain' || mode === 'point') {
        // 答案/解析过长换行：如果看起来是选项或新题不会到这里
        const om = OPTION_LINE_RE.exec(line)
        if (mode === 'answer' && om && options.length === 0) {
          // 不应该发生（选项在答案前），忽略
        }
        if (mode === 'answer') answerLine += line
        else if (mode === 'explain') explainLines.push(line)
        else pointLines.push(line)
        continue
      }

      // 选项行（大小写字母都接受，如 "a. 内容" 小写选项）
      const om = OPTION_LINE_RE.exec(line)
      if (om) {
        options.push(normSpace(om[2]))
        lastOptionLetter = om[1].toUpperCase()
        mode = 'option'
        continue
      }
      // 选项续行（"A． xx" 后面换行）
      if (mode === 'option' && options.length > 0) {
        const expectedNext = String.fromCharCode(lastOptionLetter.charCodeAt(0) + 1)
        const m2 = OPTION_LINE_RE.exec(line)
        if (m2 && m2[1].toUpperCase() === expectedNext) {
          options.push(normSpace(m2[2]))
          lastOptionLetter = m2[1].toUpperCase()
          continue
        }
        // 行内多选项："A．xx B．xx"
        const inline = splitInlineOptions(line)
        if (inline && inline.length >= 2) {
          for (const v of inline) options.push(v)
          lastOptionLetter = String.fromCharCode(65 + options.length - 1)
          continue
        }
        // 续行并入最后一个选项
        options[options.length - 1] = normSpace(options[options.length - 1] + line)
        continue
      }

      // 题干续行（选项出现前的行）
      if (mode === 'stem') {
        // 题干中也可能出现 "A．xx B．xx" 的题（少见）
        stemLines.push(line)
      } else if (mode === 'option') {
        // 已在上面处理
      }
    }

    // 处理题干内嵌选项（如 "题干…… A．xx B．xx C．xx"）
    let stem = stemLines.join(' ')
    if (options.length === 0) {
      const inline = splitInlineOptions(stem)
      if (inline && inline.length >= 2) {
        // 找到题干内第一个选项标记的位置
        const firstIdx = stem.search(/(?:^|\s)[A-H]\s*[.．、]\s*/)
        if (firstIdx > 0) {
          const pre = normSpace(stem.slice(0, firstIdx))
          const tail = stem.slice(firstIdx)
          const opts = splitInlineOptions(tail)
          if (opts && opts.length >= 2 && pre) {
            stem = pre
            options.push(...opts)
          }
        }
      }
    }

    // 答案与解析
    let correctAnswer = ''
    let answerText = ''
    if (answerLine) {
      const ca = cleanAnswer(answerLine)
      if (ca) {
        correctAnswer = ca.letter
        answerText = ca.text
      }
    }
    // 判断题：√（对）/ ×（错）/ 正确 / 错误
    let type: QuestionType = b.type ?? (options.length > 0 ? 'single' : 'short')
    if (type === 'judge' || (options.length === 0 && /^[对错√×✓✗]|正确|错误/.test(answerLine))) {
      if (/[对√✓]|正确/.test(answerLine) && !/错误/.test(answerLine)) {
        correctAnswer = '对'
        type = 'judge'
      } else if (/[错×✗]|错误/.test(answerLine)) {
        correctAnswer = '错'
        type = 'judge'
      }
    }
    // 多选：答案包含多个字母
    if (options.length > 0) {
      const letters = (correctAnswer.match(/[A-H]/g) ?? [])
      if (letters.length > 1) type = 'multiple'
      else if (type === 'judge' || type === 'short' || type === 'fill') type = 'single'
    }
    // 如果答案写了文字而不是字母，按选项内容反查字母
    if (options.length > 0 && answerText && !correctAnswer) {
      const hit = options.findIndex((o) => normSpace(o) === normSpace(answerText) || (o.length > 2 && answerText.includes(o)))
      if (hit >= 0) correctAnswer = String.fromCharCode(65 + hit)
    }
    // 答案文本对回字母（"正确答案：C（分销渠道调查）" 里 letter 已取到；或 "正确答案：销售商品、提供服务"）
    if (options.length > 0 && !correctAnswer && answerLine) {
      const hit = options.findIndex((o) => normSpace(o) === normSpace(answerLine) || normSpace(answerLine).includes(normSpace(o)))
      if (hit >= 0) correctAnswer = String.fromCharCode(65 + hit)
      else if (/^[A-H]$/.test(answerLine.trim())) correctAnswer = answerLine.trim()
    }
    if (options.length > 0 && answerText) {
      // 若 “answerText” 与选项文本完全一致而 letter 为空，也反查
      if (!correctAnswer) {
        const hit = options.findIndex((o) => normSpace(o) === normSpace(answerText))
        if (hit >= 0) correctAnswer = String.fromCharCode(65 + hit)
      }
    }
    // 选择题：正确答案如果写成「选项内容」而不是字母（如答案：Electronic Commerce），按内容反查字母
    if (options.length > 0 && answerLine) {
      const letterTok = /^[A-H](?:\s*[、,，]?\s*[A-H])*$/.test(answerLine.trim())
      if (!letterTok) {
        const target = normSpace(answerLine.replace(/^[A-H]\s*[.．、]\s*/, ''))
        const exact = options.findIndex((o) => normSpace(o) === target)
        if (exact >= 0) correctAnswer = String.fromCharCode(65 + exact)
        else if (answerText) {
          const t2 = normSpace(answerText)
          const ex2 = options.findIndex((o) => normSpace(o) === t2)
          if (ex2 >= 0) correctAnswer = String.fromCharCode(65 + ex2)
        }
      }
    }
    // 判断题答案若写成“√（对）”等已被处理；如果没匹配上但 answerLine 是“对/错”
    if (answerLine && /^(对|错|正确|错误)$/.test(answerLine.trim())) {
      correctAnswer = /对|正确/.test(answerLine) ? '对' : '错'
      type = 'judge'
    }
    if (!correctAnswer && answerLine) correctAnswer = answerLine

    const explanation = [pointLines.length ? `考点：${pointLines.join(' ')}` : '', explainLines.join(' ')].filter(Boolean).join('\n')
    stem = normSpace(stem)

    // 选择题答案必须是合法字母；如果答案落在选项范围外，视为无法核实，避免判分永远错
    if (type === 'single' || type === 'multiple') {
      const letters = (correctAnswer.match(/[A-H]/g) ?? [])
      if (letters.length === 0 || letters.some((L) => L.charCodeAt(0) - 65 >= options.length)) {
        correctAnswer = ''
        issues.push('答案无法对应选项，已标为待核实')
      }
    }
    if (!stem) issues.push('题干为空')
    if (!answerLine) issues.push('未找到答案')
    if ((type === 'single' || type === 'multiple') && options.length < 2) issues.push('选项不足 2 个')
    const pending = !answerLine.trim() || !correctAnswer

    out.push({
      index: idx,
      number: b.number,
      type,
      content: stem,
      options,
      correctAnswer: pending ? '' : correctAnswer,
      explanation,
      source: sourceName,
      verificationStatus: pending ? 'unverified' : 'source-answer',
      raw: b.lines.join('\n'),
      issues,
    })
  }
  return out
}

/** 解析 PDF 文字提取结果时，判断是否为扫描件（文字极少） */
export function isLikelyScanned(text: string, pageCount: number): boolean {
  const compact = text.replace(/\s+/g, '')
  return compact.length < Math.max(30, pageCount * 20)
}
