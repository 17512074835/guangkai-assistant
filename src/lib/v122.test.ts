import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
if (typeof (globalThis as any).localStorage === 'undefined') {
  const store = new Map<string, string>()
  ;(globalThis as any).localStorage = { getItem: (k: string) => (store.has(k) ? store.get(k)! : null), setItem: (k: string, v: string) => { store.set(k, String(v)) }, removeItem: (k: string) => { store.delete(k) }, clear: () => { store.clear() } }
}
import { db as appDb, addCourse, addQuestion, exportAll, importBackup, clearAllData } from '../db/index'
import { getPetView, setPetArt, setPetCustomArt, petArtOf, PET_ART_SPECIES } from '../db/adventure'
import { getProfile, saveProfile } from '../db/appdata'
import { backgroundStyle, backgroundCss, BACKGROUND_PRESETS } from '../lib/customize'
import { APP_VERSION } from '../version'

const T = () => [appDb.courses, appDb.questions, appDb.wrongQuestions, appDb.answerHistory, appDb.rounds, appDb.exams, appDb.verifications, appDb.platformAnswers, appDb.rewardDays, appDb.rewardLedger, appDb.rewardAchievements, appDb.pets, appDb.chests, appDb.challenges, appDb.mapProgress, appDb.adventureMeta, appDb.questionEdits, appDb.userFeedback, appDb.lookups, appDb.qualityMeta, appDb.appMeta, appDb.meta] as any
async function reset() { const t = T(); await (appDb.transaction as any)('rw', t, async () => { for (const x of t) await x.clear() }); localStorage.clear() }
beforeEach(reset)

describe('v1.2.2 宠物形象（只改外观，不改成长）', () => {
  it('六种原创卡通形象可用，默认映射旧宠物为 cat', async () => {
    expect(PET_ART_SPECIES.map((s) => s.id)).toEqual(['cat', 'dog', 'rabbit', 'fox', 'bear', 'dragon'])
    const v = await getPetView()
    expect(v.artSpecies).toBe('cat') // 旧默认（mochi）→ cat 外观
    expect(v.customArt).toBeUndefined()
  })

  it('切换 artSpecies 不改变 exp/物种/皮肤/互动/阶段', async () => {
    const before = (await getPetView()).pet
    const p = await setPetArt('dragon')
    expect(p.artSpecies).toBe('dragon')
    expect(p.exp).toBe(before.exp)
    expect(p.interactions).toBe(before.interactions)
    expect(p.species).toBe(before.species)
    expect(p.skin).toBe(before.skin)
    expect(p.unlockedSkins).toEqual(before.unlockedSkins)
    const v = await getPetView()
    expect(v.artSpecies).toBe('dragon')
    expect(v.stage.name).toBe(before.exp >= 60 ? '少年' : '幼崽')
  })

  it('非法形象被拒绝', async () => {
    await expect(setPetArt('unicorn')).rejects.toThrow(/未知/)
    await expect(setPetArt('')).rejects.toThrow()
  })

  it('自定义宠物图：接受合法 dataURL，拒绝非图片/超大；清除后回到卡通形象', async () => {
    const url = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const p = await setPetCustomArt(url)
    expect(p.customArt).toBe(url)
    let v = await getPetView(); expect(v.customArt).toBe(url)
    await expect(setPetCustomArt('not-an-image')).rejects.toThrow(/格式/)
    await expect(setPetCustomArt('data:image/png;base64,' + 'A'.repeat(1_600_001))).rejects.toThrow(/太大/)
    const cleared = await setPetCustomArt(null)
    expect(cleared.customArt).toBeUndefined()
    v = await getPetView(); expect(v.customArt).toBeUndefined()
    expect(petArtOf(v.pet).artSpecies).toBe('cat')
  })

  it('备份导出/清空/导入恢复：宠物外观保留，旧记录兼容', async () => {
    await setPetArt('fox')
    const url = 'data:image/jpeg;base64,' + 'A'.repeat(100)
    await setPetCustomArt(url)
    const backup = await exportAll()
    const pet = backup.pets!.find((x: any) => x.id === 'me')!
    expect(pet.artSpecies).toBe('fox')
    expect(pet.customArt).toBe(url)
    await clearAllData()
    expect(await appDb.pets.count()).toBe(0)
    await importBackup(backup)
    const restored = await getPetView()
    expect(restored.artSpecies).toBe('fox')
    expect(restored.customArt).toBe(url)
    expect(restored.pet.exp).toBe(pet.exp)
  })
})

describe('v1.2.2 个人资料自定义头像与背景', () => {
  it('默认头像无图、无背景；保存 avatarImage 与 centerBackground 后读回', async () => {
    const p0 = await getProfile()
    expect(p0.avatarImage).toBeUndefined()
    expect(p0.centerBackground).toBeUndefined()
    const p1 = await saveProfile({ avatarImage: 'data:image/png;base64,AAAA', centerBackground: { type: 'builtin', value: 'aurora' } })
    expect(p1.avatarImage).toBe('data:image/png;base64,AAAA')
    expect(p1.centerBackground?.value).toBe('aurora')
    const p2 = await getProfile()
    expect(p2.avatarImage).toBe('data:image/png;base64,AAAA')
    expect(p2.centerBackground?.type).toBe('builtin')
  })

  it('backgroundCss / backgroundStyle：内置素材 / 渐变 / 纯色 / 图片 / 默认', () => {
    expect(backgroundCss(undefined)).toBe('')
    expect(backgroundCss({ type: 'default', value: '' })).toBe('')
    expect(backgroundCss({ type: 'builtin', value: 'ocean' })).toBe(BACKGROUND_PRESETS.find((x) => x.id === 'ocean')!.css)
    expect(backgroundCss({ type: 'solid', value: '#eef2ff' })).toBe('#eef2ff')
    expect(backgroundCss({ type: 'gradient', value: 'linear-gradient(1deg,#000,#fff)' })).toBe('linear-gradient(1deg,#000,#fff)')
    expect(backgroundStyle({ type: 'builtin', value: 'aurora' }).backgroundSize).toBe('cover')
    expect(backgroundCss({ type: 'builtin', value: 'no-such' })).toBe('')
  })

  it('头像/背景进入备份与恢复（v7 appMeta），恢复默认后字段清除', async () => {
    await saveProfile({ avatarImage: 'data:image/jpeg;base64,BBBB', centerBackground: { type: 'solid', value: '#fef3c7' }, nickname: '鲸鱼' })
    const c = await addCourse({ name: '保留课' })
    await addQuestion({ courseId: c.id, type: 'single', content: 'v122 备份题', options: ['A', 'B'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'source-answer' })
    const backup = await exportAll()
    expect(backup.version).toBe(7)
    const meta = backup.appMeta!.find((m: any) => m.key === 'profile')!.value as any
    expect(meta.avatarImage).toBe('data:image/jpeg;base64,BBBB')
    expect(meta.centerBackground).toEqual({ type: 'solid', value: '#fef3c7' })
    await clearAllData(); await importBackup(backup)
    const p = await getProfile()
    expect(p.nickname).toBe('鲸鱼')
    expect(p.avatarImage).toBe('data:image/jpeg;base64,BBBB')
    expect(p.centerBackground).toEqual({ type: 'solid', value: '#fef3c7' })
    await saveProfile({ avatarImage: undefined, centerBackground: undefined })
    const p2 = await getProfile(); expect(p2.avatarImage).toBeUndefined(); expect(p2.centerBackground).toBeUndefined()
  })

  it('版本号 1.2.2（现行校验）', () => { expect(APP_VERSION).toBe('1.2.4') })
})
