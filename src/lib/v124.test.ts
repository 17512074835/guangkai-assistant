/**
 * v1.2.4 回归守护测试（静态断言，配合 v124_e2e.py 做真实浏览器验证）：
 *  - 配置层：PWA 预缓存包含内置题库 JSON（离线首开可用）
 *  - 页面层：欢迎页不写死题数；薄弱知识点专项刷题接线（App 写 gk-kp-request / AnswerPage 读并开轮）
 *  - 同步层：三条同步入口统一经 importBackup（不再各自补题）
 */
import { describe, it, expect } from 'vitest'
import viteCfg from '../../vite.config.ts?raw'
import welcomeSrc from '../pages/WelcomePage.tsx?raw'
import appSrc from '../App.tsx?raw'
import answerSrc from '../pages/AnswerPage.tsx?raw'
import dbSrc from '../db/index.ts?raw'
import syncSrc from '../lib/sync.ts?raw'

describe('v1.2.4 PWA 离线内置题库配置', () => {
  it('vite.config.ts 的 workbox.globPatterns 含 json，且单文件上限足够容纳内置题库', () => {
    expect(viteCfg).toMatch(/globPatterns:\s*\[[^\]]*json/)
    expect(viteCfg).toMatch(/maximumFileSizeToCacheInBytes:\s*6\s*\*\s*1024\s*\*\s*1024/)
  })

  it('欢迎页不再用写死的课程/题目数兜底', () => {
    expect(welcomeSrc).not.toMatch(/\{\s*courses\s*\|\|\s*\d+/)
    expect(welcomeSrc).not.toMatch(/\{\s*questions\s*\|\|\s*\d+/)
  })
})

describe('v1.2.4 薄弱知识点专项刷题接线', () => {
  it('App 写入 gk-kp-request 且 AnswerPage 读取同一个键并调用 startKnowledgePointRound', () => {
    expect(appSrc).toContain("sessionStorage.setItem('gk-kp-request'")
    expect(answerSrc).toContain("sessionStorage.getItem('gk-kp-request')")
    expect(answerSrc).toContain('startKnowledgePointRound(req.courseId, req.knowledgePoint')
    const idx = answerSrc.indexOf("sessionStorage.getItem('gk-kp-request')")
    expect(answerSrc.slice(idx, idx + 200)).toContain("sessionStorage.removeItem('gk-kp-request')")
  })
})

describe('v1.2.4 备份恢复/云同步共用同一套导入规则', () => {
  it('importBackup 对已有课程也导入学习记录（不再只认新增课程集合）', () => {
    expect(dbSrc).not.toContain('const activeCourseIds = new Set<string>()')
    expect(dbSrc).toContain('const usableCourseIds = new Set<string>()')
    for (const v of ['wrongQuestions', 'answerHistory', 'rounds', 'exams', 'verifications', 'platformAnswers']) {
      expect(dbSrc).toContain(`backup.${v}`)
    }
    const cnt = dbSrc.split('usableCourseIds.has(').length - 1
    expect(cnt).toBeGreaterThanOrEqual(7)
  })

  it('sync.ts 两条导入入口统一走 importBackup，且不再在外部单独补题', () => {
    expect(syncSrc).toMatch(/async function applySnapshot\(snapshot: BackupFile\): Promise<void> \{\n  await importBackup\(snapshot\)\n\}/)
    expect(syncSrc).toContain('await importBackup(snap)')
    expect(syncSrc).not.toContain('for (const q of snapshot.questions ?? [])')
    expect(syncSrc).not.toContain('for (const q of snap.questions ?? [])')
  })
})
