import { describe, it, expect } from 'vitest'
import { parseQuestionsFromText, isLikelyScanned } from './pdfImport'

const sample = `第一部分 单项选择题（共3题）
1．市场环境调查不包括（）。
A．经济环境调查
B．文化环境调查
C．分销渠道调查
D．政治环境调查
【答案】C（分销渠道调查）
【考点】市场环境调查的内容
【讲解】"分销渠道"属于市场状况调查的内容。

2. 以下哪些属于电子商务的特点？（ ）
A. 覆盖面广
B. 交易效率高
C. 使用复杂
D. 交易成本低
正确答案：ABD
解析：使用复杂不是特点。

3、域名的二级域名是（ ）。
A．com
B．sina
C．cn
D．www
【答案】B

第二部分 判断题（共2题）
1. 市场调查的全过程可分为调查准备、调查实施和总结三个阶段。（ ）
正确答案：√（对）

2. 抽样调查中，样本的偏差会导致系统性误差。
正确答案：×（错）

3. 这道题没有答案。
`

describe('PDF 文本解析', () => {
  it('解析单选、多选、判断、无答案题', () => {
    const items = parseQuestionsFromText(sample, 'test.pdf')
    expect(items.length).toBe(6)
    const q1 = items[0]
    expect(q1.type).toBe('single')
    expect(q1.content).toBe('市场环境调查不包括（）。')
    expect(q1.options).toEqual(['经济环境调查', '文化环境调查', '分销渠道调查', '政治环境调查'])
    expect(q1.correctAnswer).toBe('C')
    expect(q1.explanation).toContain('分销渠道')
    expect(q1.explanation).toContain('考点：市场环境调查的内容')
    expect(q1.verificationStatus).toBe('source-answer')

    const q2 = items[1]
    expect(q2.type).toBe('multiple')
    expect(q2.correctAnswer).toBe('ABD')
    expect(q2.explanation).not.toContain('考点')

    const q3 = items[2]
    expect(q3.correctAnswer).toBe('B')

    const j1 = items[3]
    expect(j1.type).toBe('judge')
    expect(j1.correctAnswer).toBe('对')
    expect(j1.options).toEqual([])

    const j2 = items[4]
    expect(j2.type).toBe('judge')
    expect(j2.correctAnswer).toBe('错')

    const j3 = items[5]
    expect(j3.verificationStatus).toBe('unverified')
    expect(j3.correctAnswer).toBe('')
    expect(j3.issues).toContain('未找到答案')
  })

  it('识别扫描件（文字过少）', () => {
    expect(isLikelyScanned('', 3)).toBe(true)
    expect(isLikelyScanned('abc', 3)).toBe(true)
    expect(isLikelyScanned(sample, 1)).toBe(false)
  })

  it('无答案的选择题标为待核实', () => {
    const text = '1. 测试题干（ ）\nA. 甲\nB. 乙\nC. 丙\nD. 丁\n'
    const items = parseQuestionsFromText(text)
    expect(items[0].type).toBe('single')
    expect(items[0].verificationStatus).toBe('unverified')
    expect(items[0].correctAnswer).toBe('')
  })
})
