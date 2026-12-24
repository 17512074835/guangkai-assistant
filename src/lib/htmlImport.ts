/** 网页抓题：解析 Moodle 试答回顾页的 HTML（已登录页面保存下来的源码 / 书签工具抓取的 JSON） */
import type { QuestionType } from '../db/types'
import type { ParsedQuestion } from './pdfImport'

const LETTER_PREFIX = /^[a-hA-H]\s*[.．、)]\s*/

function normSpace(s: string): string {
  return (s ?? '').replace(/\u00a0|\u3000/g, ' ').replace(/\s+/g, ' ').trim()
}

function optionTextFromLabel(label: Element): string {
  return normSpace(label.textContent ?? '').replace(LETTER_PREFIX, '')
}

/** 从「正确答案是…」文本里取出答案内容（选项文字或 对/错） */
function extractAnswerText(rightText: string): string {
  let m = /正确答案是[：:]\s*(.+)$/.exec(rightText)
  if (!m) m = /正确答案是[“"](.+?)[”"]/.exec(rightText)
  return m ? normSpace(m[1]) : ''
}

const TYPE_SET: QuestionType[] = ['single', 'multiple', 'judge', 'fill', 'short']

/** 将 Moodle review.php 的 HTML 解析成题目（需在浏览器环境里用 DOMParser） */
export function parseMoodleReviewHtml(html: string, sourceName: string): ParsedQuestion[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const nodes = Array.from(doc.querySelectorAll('.que'))
  const out: ParsedQuestion[] = []
  let running = 0
  for (const q of nodes) {
    const qtext = q.querySelector('.qtext')
    if (!qtext) continue
    const stem = normSpace(qtext.textContent ?? '')
    if (!stem) continue
    running += 1
    const idm = /question-\d+-(\d+)/.exec(q.id ?? '')
    const number = idm ? Number(idm[1]) : running
    const answerEl = q.querySelector('.answer')
    const labels = answerEl ? Array.from(answerEl.querySelectorAll('label')) : []
    const options = labels
      .map(optionTextFromLabel)
      .filter((t) => t && t !== '清空我的选择')

    const rightEl = q.querySelector('.rightanswer')
    const rightText = rightEl ? normSpace(rightEl.textContent ?? '') : ''
    let ansText = extractAnswerText(rightText)

    // 选项被标记为正确（review 页面给正确选项加了 correct 类）
    const correctLabels: string[] = []
    if (answerEl) {
      answerEl.querySelectorAll('.correct').forEach((el) => {
        const lab = el.querySelector('label')
        if (lab) correctLabels.push(optionTextFromLabel(lab))
      })
    }

    const cls = q.className ?? ''
    let type: QuestionType = 'short'
    let correctAnswer = ''
    let issues: string[] = []

    const isTF =
      /truefalse/.test(cls) ||
      (options.length === 2 && options[0] === '对' && options[1] === '错') ||
      /^(对|错|正确|错误)$/.test(ansText)

    if (isTF) {
      type = 'judge'
      const t = ansText.replace(/[。.]$/, '')
      if (t === '对' || t === '正确' || t === '√') correctAnswer = '对'
      else if (t === '错' || t === '错误' || t === '×') correctAnswer = '错'
      else if (correctLabels.length) correctAnswer = /对/.test(correctLabels[0]) ? '对' : '错'
    } else if (options.length >= 2) {
      // 多选/单选：先看 DOM 的 correct 标记，再看答案文本
      const idxs: number[] = []
      if (correctLabels.length) {
        for (const t of correctLabels) {
          const i = options.findIndex((o) => o === t || o.replace(/[；;。.\s]/g, '') === t.replace(/[；;。.\s]/g, ''))
          if (i >= 0) idxs.push(i)
        }
      }
      if (idxs.length === 0 && ansText) {
        if (/^[A-Ha-h](?:\s*[,，、]\s*[A-Ha-h])*$/.test(ansText)) {
          const letters = ansText.toUpperCase().match(/[A-H]/g) ?? []
          for (const L of letters) {
            const i = L.charCodeAt(0) - 65
            if (i < options.length) idxs.push(i)
          }
        } else {
          // 答案写成选项内容：找完全一致；否则按包含匹配（多选可能用分隔符拼在一起）
          const exact = options.map((o, i) => ({ o, i })).filter((x) => x.o === ansText)
          if (exact.length) {
            idxs.push(exact[0].i)
          } else {
            // 按分隔符拆分后再匹配
            const parts = ansText.split(/[；;、]/).map((s) => s.trim()).filter(Boolean)
            const pools = parts.length > 1 ? parts : [ansText]
            for (const p of pools) {
              const hit = options.findIndex((o) => o === p || (p.length > 2 && (p.includes(o) || o.includes(p))))
              if (hit >= 0 && !idxs.includes(hit)) idxs.push(hit)
            }
          }
        }
      }
      const uniq = Array.from(new Set(idxs)).sort((a, b) => a - b)
      if (uniq.length) {
        correctAnswer = uniq.map((i) => String.fromCharCode(65 + i)).join('')
        type = uniq.length > 1 ? 'multiple' : 'single'
      } else {
        type = /multiple/.test(cls) ? 'multiple' : 'single'
        issues.push('未找到答案')
      }
    } else if (/essay|shortanswer|match|multianswer|cloze/.test(cls)) {
      type = /essay|shortanswer/.test(cls) ? 'short' : 'fill'
      if (ansText) correctAnswer = ansText
      else issues.push('未找到答案')
    } else {
      type = 'short'
      if (ansText) correctAnswer = ansText
      else issues.push('未找到答案')
    }

    const explanation = normSpace(q.querySelector('.generalfeedback')?.textContent ?? '')

    out.push({
      index: out.length + 1,
      number,
      type,
      content: stem,
      options: type === 'judge' ? [] : options,
      correctAnswer,
      explanation,
      source: sourceName,
      verificationStatus: correctAnswer ? 'source-answer' : 'unverified',
      raw: '',
      issues,
    })
  }
  return out
}

export interface BookmarksJson {
  format: 'guangkai-questions'
  version: 1
  source?: string
  exportedAt?: number
  questions: {
    number?: number
    type: string
    content: string
    options: string[]
    correctAnswer: string
    explanation?: string
  }[]
}

/** 解析书签工具（或任何同格式）导出的题目 JSON */
export function parseGuangkaiQuestionsJson(raw: unknown, sourceName: string): ParsedQuestion[] {
  if (typeof raw !== 'object' || raw === null) throw new Error('不是有效的题目 JSON')
  const r = raw as Record<string, unknown>
  if (r.format !== 'guangkai-questions') throw new Error('JSON 格式不是「guangkai-questions」')
  if (!Array.isArray(r.questions)) throw new Error('缺少 questions 数组')
  const out: ParsedQuestion[] = []
  r.questions.forEach((q: unknown, i: number) => {
    if (typeof q !== 'object' || q === null) return
    const it = q as Record<string, unknown>
    const content = typeof it.content === 'string' ? normSpace(it.content) : ''
    if (!content) return
    const type = (TYPE_SET.includes(it.type as QuestionType) ? it.type : 'single') as QuestionType
    const options = Array.isArray(it.options) ? it.options.filter((o): o is string => typeof o === 'string') : []
    const correctAnswer = typeof it.correctAnswer === 'string' ? it.correctAnswer.trim() : ''
    const explanation = typeof it.explanation === 'string' ? normSpace(it.explanation) : ''
    const number = typeof it.number === 'number' ? it.number : i + 1
    out.push({
      index: i + 1,
      number,
      type,
      content,
      options: type === 'judge' ? [] : options,
      correctAnswer,
      explanation,
      source: sourceName,
      verificationStatus: correctAnswer ? 'source-answer' : 'unverified',
      raw: '',
      issues: correctAnswer ? [] : ['未找到答案'],
    })
  })
  return out
}

/** 书签工具源码：在已登录的试答回顾页面点一下 → 抓取整页（showall=1）→ 下载 JSON */
export const BOOKMARKLET_CODE = `javascript:(async()=>{try{
var u=new URL(location.href);
if(u.pathname.indexOf('/mod/quiz/review.php')<0){alert('请先在「试答回顾」页面使用（review.php 开头的网址）');return}
u.searchParams.set('showall','1');
var r=await fetch(u.href,{credentials:'include'});
var html=await r.text();
var doc=new DOMParser().parseFromString(html,'text/html');
var norm=function(s){return (s||'').replace(/\\s+/g,' ').trim()};
var out=[];
var normOpt=function(t){return norm(t).replace(/^[a-hA-H]\\s*[.．、)]\\s*/,'')};
doc.querySelectorAll('.que').forEach(function(q,idx){
  var qt=q.querySelector('.qtext'); if(!qt)return;
  var stem=norm(qt.textContent); if(!stem)return;
  var ans=Array.prototype.slice.call(q.querySelectorAll('.answer label')).map(function(l){return normOpt(l.textContent)}).filter(function(t){return t&&t!=='清空我的选择'});
  var right=q.querySelector('.rightanswer'); var rt=right?norm(right.textContent):'';
  var m=/正确答案是[：:]\\s*(.+)$/.exec(rt); if(!m)m=/正确答案是[“"](.+?)[”"]/.exec(rt);
  var at=m?norm(m[1]):'';
  var cl=[]; q.querySelectorAll('.answer .correct label').forEach(function(l){cl.push(normOpt(l.textContent))});
  var cls=q.className||''; var type='short'; var ca='';
  var tf=/truefalse/.test(cls)||(ans.length===2&&ans[0]==='对'&&ans[1]==='错')||/^(对|错|正确|错误)[。.]?$/.test(at);
  if(tf){type='judge'; ca=/^错|错误/.test(at)?'错':'对'; if(!at&&cl.length)ca=/对/.test(cl[0])?'对':'错';}
  else if(ans.length>=2){
    var idxs=[];
    cl.forEach(function(t){var i=ans.indexOf(t); if(i>=0&&idxs.indexOf(i)<0)idxs.push(i)});
    if(!idxs.length&&at){
      if(/^[A-Ha-h](\\s*[,，、]\\s*[A-Ha-h])*$/.test(at)){at.toUpperCase().replace(/[^A-H]/g,'').split('').forEach(function(L){var i=L.charCodeAt(0)-65; if(i<ans.length&&idxs.indexOf(i)<0)idxs.push(i)})}
      else{var hit=ans.indexOf(at); if(hit>=0)idxs.push(hit); else{ans.forEach(function(o,i){if(at.length>2&&(at.indexOf(o)>=0)&&idxs.indexOf(i)<0)idxs.push(i)})}}
    }
    idxs.sort(function(a,b){return a-b});
    ca=idxs.map(function(i){return String.fromCharCode(65+i)}).join('');
    type=ca.length>1?'multiple':'single';
  }
  var gf=q.querySelector('.generalfeedback');
  out.push({number:idx+1,type:type,content:stem,options:type==='judge'?[]:ans,correctAnswer:ca,explanation:gf?norm(gf.textContent):''});
});
if(!out.length){alert('页面上没有找到题目。请确认已登录并打开「试答回顾」页面');return}
var data={format:'guangkai-questions',version:1,source:location.href,exportedAt:Date.now(),questions:out};
var blob=new Blob([JSON.stringify(data,null,1)],{type:'application/json'});
var a=document.createElement('a'); a.href=URL.createObjectURL(blob);
a.download='广开-抓题-'+(u.searchParams.get('cmid')||'quiz')+'-'+out.length+'题.json';
a.click(); setTimeout(function(){URL.revokeObjectURL(a.href)},5000);
}catch(e){alert('抓取失败：'+e.message)}})();`

/** 给 <a href> 用的书签地址 */
export function bookmarkletHref(): string {
  return BOOKMARKLET_CODE
}
