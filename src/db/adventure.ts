/** 学习冒险乐园（v0.9.0）数据层：宠物成长、每日宝箱、每日挑战、冒险地图、勋章、装扮、AI 伙伴、年度报告 */
import { db, newId } from './index'
import { localDateStr, getRewardSummary, computeStreak } from './reward'
import {
  MEDALS, RARITY_LABELS, PET_STAGES, PET_SPECIES, PET_SKINS, PET_ART_SPECIES, defaultArtOf, petStageOf, PET_DAILY_EXP_CAP,
  PET_EXP_PER_ANSWER, PET_EXP_PER_REVIEW, PET_EXP_PER_CHECKIN, PET_INTERACTIONS, PET_EXPRESSIONS, PET_ACTION_BY_INTERACTION,
  CHEST_REWARDS, CHEST_REQUIRED_ANSWERS, DRESS_ITEMS, DEFAULT_DRESS, DAILY_CHALLENGE_SIZE,
  DAILY_CHALLENGE_SECONDS, DAILY_CHALLENGE_REWARD_POINTS, COURSE_MEDAL_PREFIX,
  seededShuffle, hashSeed, AI_ROLE_PROMPTS, AI_ROLE_LABELS, AI_SYSTEM_NOTE, DRESS_SLOT_LABELS,
  type PetState, type PetSpecies, type ChestRecord, type ChestReward, type ChestRewardDef, type DailyChallenge,
  type MapLevelState, type CourseMapState, type DressProfile, type DressItem, type AiPartner, type AiRole, type AiMessage,
  type YearReport, type MedalDef,
} from './adventure-types'
import type { Question, AchievementRecord } from './types'
import { inferKnowledgePoint, UNCATEGORIZED } from '../lib/knowledge'
import { classifyByCourse, courseTopicLabels, topicSetOf } from '../lib/courseTopics'
import { callDeepSeek, loadAiSettings } from '../lib/ai'

/** 地图进度持久化记录（与 db.mapProgress 表一致） */
export type MapProgressRecord = {
  id: string
  courseId: string
  levelKey: string
  kind: string
  clearedIds: string[]
  completed: boolean
  completedAt?: number
}

const META_DRESS = 'dress-profile'
const META_AI = 'ai-partner'

// ================= 工具 =================

async function metaGet<T>(table: typeof db.adventureMeta, key: string): Promise<T | undefined> {
  const rec = await table.get(key)
  return rec?.value as T | undefined
}

async function metaPut<T>(table: typeof db.adventureMeta, key: string, value: T): Promise<void> {
  await table.put({ key, value })
}

function defaultPet(): PetState {
  const now = Date.now()
  return {
    id: 'me', name: '团子', species: 'mochi', exp: 0, unlockedSkins: ['classic'], skin: 'classic',
    interactions: 0, growth: { date: localDateStr(new Date(now)), questionIds: [], earnedToday: 0 }, createdAt: now,
  }
}

function defaultDress(): DressProfile {
  return { ...DEFAULT_DRESS, owned: [], showcase: [] }
}

async function ensurePet(): Promise<PetState> {
  let p = await db.pets.get('me')
  if (!p) { p = defaultPet(); await db.pets.add(p) }
  return p
}

// ================= 电子宠物 =================

export interface PetView {
  pet: PetState
  speciesName: string
  emoji: string
  /** v1.2.2 当前展示的卡通形象 id（cat/dog/rabbit/fox/bear/dragon 或历史形象） */
  artSpecies: string
  /** v1.2.2 自定义上传/手绘图片 dataURL */
  customArt?: string
  stage: { stage: number; name: string; minExp: number; next: { name: string; minExp: number } | null; progress: number }
  /** 长时间不学习（超过 3 天没有成长）→ 想念用户；不死亡不掉级 */
  mood: 'miss-you' | 'happy' | 'normal'
  moodText: string
  availableSkins: typeof PET_SKINS
  unlockedSpecies: PetSpecies[]
  interactionLog: string[]
}

export function petMoodOf(pet: PetState, now: number = Date.now()): { mood: PetView['mood']; text: string } {
  const last = pet.lastGrowthAt ?? pet.createdAt
  const days = Math.floor((now - last) / 86400000)
  if (days >= 3) return { mood: 'miss-you', text: `好久没一起学习了，${pet.name} 有点想你……回来陪它做几道题吧` }
  const today = localDateStr(new Date(now))
  if (pet.lastGrowthAt && localDateStr(new Date(pet.lastGrowthAt)) === today) return { mood: 'happy', text: `${pet.name} 今天学得很开心！` }
  return { mood: 'normal', text: `${pet.name} 正在等你一起学习` }
}

export async function getPetView(now: number = Date.now()): Promise<PetView> {
  const pet = await ensurePet()
  const sp = PET_SPECIES[pet.species]
  const mood = petMoodOf(pet, now)
  const st = petStageOf(pet.exp)
  // 阶段解锁：到青年解锁小蛟龙、到成年解锁小凤凰
  return {
    pet, speciesName: sp.name, emoji: sp.emoji, artSpecies: pet.artSpecies ?? defaultArtOf(pet.species), customArt: pet.customArt,
    stage: st, mood: mood.mood, moodText: mood.text,
    availableSkins: PET_SKINS, unlockedSpecies: ['mochi', 'jiaolong', 'fenghuang'], interactionLog: [],
  }
}

/** 改名 */
export async function renamePet(name: string): Promise<PetState> {
  const n = name.trim().slice(0, 12)
  if (!n) throw new Error('宠物名字不能为空')
  const pet = await ensurePet()
  const updated = { ...pet, name: n }
  await db.pets.put(updated)
  return updated
}

/** v1.2.2 更换宠物卡通形象（仅外观；等级、经验、阶段、物种进度一律不动） */
export async function setPetArt(artSpecies: string): Promise<PetState> {
  const pet = await ensurePet()
  const id = (artSpecies || '').trim()
  if (!id) throw new Error('请选择宠物形象')
  const allowed = new Set<string>([...PET_ART_SPECIES.map((s) => s.id), 'mochi', 'jiaolong', 'fenghuang'])
  if (!allowed.has(id)) throw new Error('未知的宠物形象')
  const updated: PetState = { ...pet, artSpecies: id }
  await db.pets.put(updated)
  return updated
}

/** v1.2.2 上传/手绘自定义宠物图片（dataURL，≤ 1.5MB 字符）；传 null 清除自定义图，回到卡通形象 */
export async function setPetCustomArt(dataUrl: string | null): Promise<PetState> {
  const pet = await ensurePet()
  if (dataUrl && dataUrl.length > 1_600_000) throw new Error('图片太大了，请换一张小一点的（建议 512px 以内）')
  if (dataUrl && !/^data:image\/(png|jpeg|webp);base64,/.test(dataUrl)) throw new Error('图片格式不支持')
  const updated: PetState = { ...pet, customArt: dataUrl ?? undefined }
  await db.pets.put(updated)
  return updated
}

/** 宠物当前形象（供备份/展示用） */
export function petArtOf(pet: PetState): { artSpecies: string; customArt?: string } {
  return { artSpecies: pet.artSpecies ?? defaultArtOf(pet.species), customArt: pet.customArt }
}

/** 切换宠物种类（小蛟龙需青年阶段，小凤凰需累计 300 积分） */
export async function switchPetSpecies(species: PetSpecies): Promise<PetState> {
  const pet = await ensurePet()
  const st = petStageOf(pet.exp)
  if (species === 'jiaolong' && st.stage < 2) throw new Error('宠物达到「青年」阶段才能解锁小蛟龙')
  if (species === 'fenghuang') {
    const sum = await getRewardSummary()
    if (sum.totalEarned < 300) throw new Error('累计获得 300 积分才能解锁小凤凰')
  }
  const skin = species === pet.species ? pet.skin : (species === 'jiaolong' ? 'jiaolong-classic' : species === 'fenghuang' ? 'fenghuang-classic' : 'classic')
  const unlockedSkins = Array.from(new Set([...(pet.unlockedSkins ?? []), skin]))
  const updated = { ...pet, species, skin, unlockedSkins }
  await db.pets.put(updated)
  return updated
}

/** 切换已解锁的皮肤 */
export async function equipPetSkin(skinId: string): Promise<PetState> {
  const pet = await ensurePet()
  const def = PET_SKINS.find((s) => s.id === skinId)
  if (!def) throw new Error('未知皮肤')
  if (!(pet.unlockedSkins ?? []).includes(skinId)) throw new Error('还没有解锁这个皮肤')
  const updated = { ...pet, skin: skinId, species: def.species }
  await db.pets.put(updated)
  return updated
}

/** 简单的互动（摸摸头 / 喂食 / 玩耍 / 一起学习）：只增加互动次数，不消耗资源、不加经验 */
export async function interactPet(actionId: string): Promise<{ pet: PetState; reply: string }> {
  const act = PET_INTERACTIONS.find((a) => a.id === actionId) ?? PET_INTERACTIONS[0]
  const pet = await ensurePet()
  const updated = { ...pet, interactions: (pet.interactions ?? 0) + 1, lastPetAt: Date.now() }
  await db.pets.put(updated)
  return { pet: updated, reply: act.reply }
}

/** 成长经验发放（内部）：受每日上限约束；同一题当天只算一次 */
async function addPetExp(kind: 'answer' | 'review' | 'checkin', questionId?: string, now: number = Date.now()): Promise<{ pet: PetState; gained: number; evolved: boolean }> {
  const pet = await ensurePet()
  const date = localDateStr(new Date(now))
  let growth = pet.growth && pet.growth.date === date ? { ...pet.growth, questionIds: [...pet.growth.questionIds] } : { date, questionIds: [], earnedToday: 0 }
  let gained = 0
  let evolved = false
  const beforeStage = petStageOf(pet.exp).stage
  if (kind === 'checkin') {
    if (pet.checkinExpDate === date) return { pet, gained: 0, evolved: false }
    const room = Math.max(0, PET_DAILY_EXP_CAP - growth.earnedToday)
    gained = Math.min(PET_EXP_PER_CHECKIN, room)
    growth.earnedToday += gained
    pet.checkinExpDate = date
  } else {
    if (!questionId) return { pet, gained: 0, evolved: false }
    if (growth.questionIds.includes(questionId)) return { pet, gained: 0, evolved: false }
    const room = Math.max(0, PET_DAILY_EXP_CAP - growth.earnedToday)
    if (room <= 0) return { pet, gained: 0, evolved: false }
    gained = Math.min(kind === 'review' ? PET_EXP_PER_REVIEW : PET_EXP_PER_ANSWER, room)
    growth.questionIds.push(questionId)
    growth.earnedToday += gained
  }
  const updated: PetState = { ...pet, exp: pet.exp + gained, growth, lastGrowthAt: now }
  // 阶段解锁皮肤
  const st = petStageOf(updated.exp)
  const skins = new Set(updated.unlockedSkins ?? [])
  for (const s of PET_SKINS) {
    if (s.unlock === 'stage' && st.stage >= (s.stage ?? 99)) skins.add(s.id)
  }
  // 课程完成解锁小学霸皮肤（任意一门课程全部题目都有答对记录）
  if (await hasCourseComplete()) skins.add('mochi-scholar')
  updated.unlockedSkins = Array.from(skins)
  await db.pets.put(updated)
  evolved = st.stage > beforeStage
  if (evolved) {
    // 只有阶段达到 3（成年）才发「长大啦」勋章；但同一里程碑不发多发（grantMedal 内部去重）
    if (st.stage >= 3) await grantMedal('pet-adult', '宠物长大啦', now).catch(() => {})
    // 到达「青年」阶段：解锁小蛟龙并自动换上新外观（如果还在初始团子外观）
    if (st.stage >= 2 && updated.species === 'mochi' && updated.skin === 'classic') {
      const next = { ...updated, species: 'jiaolong' as PetSpecies, skin: 'jiaolong-classic', unlockedSkins: Array.from(new Set([...updated.unlockedSkins, 'jiaolong-classic'])) }
      updated.species = next.species; updated.skin = next.skin; updated.unlockedSkins = next.unlockedSkins
      await db.pets.put(updated)
    }
    // 到达「成年」阶段：解锁小凤凰并自动换上新外观（如果还是团子）
    if (st.stage >= 3 && updated.species === 'mochi') {
      updated.species = 'fenghuang'; updated.skin = 'fenghuang-classic'
      updated.unlockedSkins = Array.from(new Set([...updated.unlockedSkins, 'fenghuang-classic']))
      await db.pets.put(updated)
    }
  }
  return { pet: updated, gained, evolved }
}

/** 是否有一门课程的所有题目都被答对过（不要求全部不同题都答过，只要每题都曾答对） */
async function hasCourseComplete(): Promise<boolean> {
  const [questions, history] = await Promise.all([db.questions.toArray(), db.answerHistory.toArray()])
  const correct = new Set<string>()
  for (const a of history) if (!a.pending && a.isCorrect) correct.add(a.questionId)
  const byCourse = new Map<string, { total: number; correct: number }>()
  for (const q of questions) {
    const c = byCourse.get(q.courseId) ?? { total: 0, correct: 0 }
    c.total += 1
    if (correct.has(q.id)) c.correct += 1
    byCourse.set(q.courseId, c)
  }
  for (const [, c] of byCourse) if (c.total > 0 && c.correct >= c.total) return true
  return false
}

/** 由奖励系统在有效答题后调用：给宠物加成长经验 */
export async function petOnAnswer(courseId: string, questionId: string, opts: { review?: boolean; now?: number } = {}): Promise<{ pet: PetState; gained: number; evolved: boolean }> {
  void courseId
  return addPetExp(opts.review ? 'review' : 'answer', questionId, opts.now)
}

/** 由奖励系统在签到后调用：给宠物加签到经验（每日一次） */
export async function petOnCheckin(now: number = Date.now()): Promise<{ pet: PetState; gained: number; evolved: boolean }> {
  return addPetExp('checkin', undefined, now)
}

// ================= 勋章（复用 rewardAchievements 表） =================

export async function grantMedal(id: string, title?: string, now: number = Date.now()): Promise<AchievementRecord | null> {
  const exists = await db.rewardAchievements.get(id)
  if (exists) return null
  const def = MEDALS.find((m) => m.id === id)
  const rec: AchievementRecord = { id, title: title ?? def?.title ?? id, unlockedAt: now }
  await db.rewardAchievements.add(rec)
  return rec
}

/** 由课程名生成专属勋章 id/title */
export function courseMedalId(courseId: string): string { return `${COURSE_MEDAL_PREFIX}${courseId}` }
export function courseMedalTitle(courseName: string): string { return `《${courseName}》通关勋章` }

/** 读取勋章解锁状态 + 定义（含课程专属勋章） */
export async function getMedalBook(): Promise<{ defs: (MedalDef & { unlockedAt?: number })[]; unlockedCount: number }> {
  const [achievements, courses] = await Promise.all([db.rewardAchievements.toArray(), db.courses.toArray()])
  const unlockedIds = new Set(achievements.map((a) => a.id))
  const unlockedAt = new Map(achievements.map((a) => [a.id, a.unlockedAt]))
  const defs: (MedalDef & { unlockedAt?: number })[] = MEDALS.map((m) => {
    return { ...m, unlockedAt: m.hidden && !unlockedIds.has(m.id) ? undefined : unlockedAt.get(m.id) }
  })
  // 课程专属勋章（每门课一枚）
  for (const c of courses) {
    const id = courseMedalId(c.id)
    defs.push({ id, title: courseMedalTitle(c.name), description: '完成这门课程的全部冒险关卡并通关最终挑战', rarity: 'epic', unlockedAt: unlockedAt.get(id) })
  }
  return { defs, unlockedCount: defs.filter((d) => d.unlockedAt).length }
}

/** 设置个人展示勋章（最多 3 枚，必须已解锁） */
export async function setShowcaseMedals(ids: string[]): Promise<string[]> {
  const dress = await ensureDress()
  const achievements = await db.rewardAchievements.toArray()
  const unlocked = new Set(achievements.map((a) => a.id))
  const chosen = Array.from(new Set(ids.filter((id) => unlocked.has(id)))).slice(0, 3)
  const updated = { ...dress, showcase: chosen }
  await db.adventureMeta.put({ key: META_DRESS, value: updated })
  return chosen
}

export async function getMedalShowcase(): Promise<string[]> {
  const dress = await ensureDress()
  return dress.showcase ?? []
}

// ================= 个人形象装扮 =================

async function ensureDress(): Promise<DressProfile> {
  const cur = await metaGet<DressProfile>(db.adventureMeta, META_DRESS)
  if (cur) return { ...defaultDress(), ...cur }
  const d = defaultDress()
  await metaPut(db.adventureMeta, META_DRESS, d)
  return d
}

export async function getDressProfile(): Promise<DressProfile> {
  return ensureDress()
}

function ownsItem(dress: DressProfile, item: DressItem): boolean {
  return item.unlock === 'default' || dress.owned.includes(item.id)
}

/** 已拥有的皮肤 id（宠物皮肤统一放在 DressProfile.owned 里） */
export async function ownSkin(skinId: string): Promise<void> {
  const dress = await ensureDress()
  const pet = await ensurePet()
  if (!dress.owned.includes(skinId)) {
    await db.adventureMeta.put({ key: META_DRESS, value: { ...dress, owned: [...dress.owned, skinId] } })
  }
  if (!pet.unlockedSkins.includes(skinId)) {
    await db.pets.put({ ...pet, unlockedSkins: [...pet.unlockedSkins, skinId] })
  }
}

/** 穿戴/装备装扮（头像框 / 背景 / 称号 / 宠物皮肤），必须已拥有 */
export async function equipDress(slot: 'avatarFrame' | 'background' | 'title' | 'petSkin', id: string): Promise<DressProfile> {
  const dress = await ensureDress()
  if (slot === 'petSkin') {
    const pet = await ensurePet()
    const def = PET_SKINS.find((s) => s.id === id)
    if (!def) throw new Error('未知皮肤')
    const owned = dress.owned.includes(id) || (pet.unlockedSkins ?? []).includes(id) || id === 'classic'
    if (!owned) throw new Error('还没有解锁这个皮肤')
    await db.pets.put({ ...pet, skin: id, species: def.species, unlockedSkins: Array.from(new Set([...(pet.unlockedSkins ?? []), id])) })
    const updated = { ...dress, petSkin: id, owned: Array.from(new Set([...dress.owned, id])) }
    await db.adventureMeta.put({ key: META_DRESS, value: updated })
    await grantMedal('dress-first', undefined).catch(() => {})
    return updated
  }
  const item = DRESS_ITEMS.find((x) => x.id === id)
  if (!item || item.slot !== slot) throw new Error('未知装扮')
  if (!ownsItem(dress, item)) throw new Error('还没有拥有这个装扮')
  const updated = { ...dress, [slot]: id } as DressProfile
  await db.adventureMeta.put({ key: META_DRESS, value: updated })
  await grantMedal('dress-first', undefined).catch(() => {})
  return updated
}

/** 用积分兑换装扮（扣除积分记入同一本账，不能重复扣除） */
export async function buyDressItem(itemId: string, now: number = Date.now()): Promise<{ dress: DressProfile; spent: number; ledgerId: string }> {
  const tables = [db.adventureMeta, db.rewardLedger, db.rewardDays, db.pets, db.rewardAchievements, db.meta, db.courses, db.questions, db.answerHistory, db.wrongQuestions]
  let result: { dress: DressProfile; spent: number; ledgerId: string } = { dress: defaultDress(), spent: 0, ledgerId: '' }
  await (db.transaction as any)('rw', tables, async () => {
    const item = DRESS_ITEMS.find((x) => x.id === itemId)
    if (!item) throw new Error('未知装扮')
    if (item.unlock === 'default') throw new Error('这是默认装扮，已经拥有')
    const dress = await ensureDress()
    if (dress.owned.includes(item.id)) throw new Error('已经拥有这个装扮，无需重复兑换')
    if (item.unlock !== 'points' || !item.price) throw new Error('这个装扮通过开宝箱或学习解锁，不能积分兑换')
    const ledger = await db.rewardLedger.toArray()
    const balance = ledger.reduce((s, e) => s + e.delta, 0)
    if (balance < item.price) throw new Error(`积分不足（需要 ${item.price}，当前 ${balance}）`)
    const date = localDateStr(new Date(now))
    const entry = { id: newId('pt'), date, at: now, type: 'dress' as const, delta: -item.price, note: `兑换装扮「${item.name}」`, balanceAfter: balance - item.price }
    await db.rewardLedger.add(entry)
    // 扣除也算当日消耗，不影响当日 earned（当日 earned 只统计获得）
    const dayRec = await db.rewardDays.get(date)
    if (dayRec) await db.rewardDays.put({ ...dayRec, updatedAt: now })
    const updated = { ...dress, owned: [...dress.owned, item.id] }
    await db.adventureMeta.put({ key: META_DRESS, value: updated })
    result = { dress: updated, spent: item.price, ledgerId: entry.id }
  })
  return result
}

/** 装扮列表带拥有/佩戴状态 */
export async function getDressCatalog(): Promise<{ items: (DressItem & { owned: boolean; equipped: boolean; currentlyOwnedByReward?: boolean })[]; dress: DressProfile }> {
  const dress = await ensureDress()
  const items: (DressItem & { owned: boolean; equipped: boolean })[] = []
  for (const it of DRESS_ITEMS) {
    items.push({ ...it, owned: ownsItem(dress, it), equipped: (dress as any)[it.slot] === it.id })
  }
  return { items, dress }
}

/** 通过奖励解锁装扮（宝箱/学习）：写入 owned */
export async function grantDressItem(itemId: string, now: number = Date.now()): Promise<void> {
  const item = DRESS_ITEMS.find((x) => x.id === itemId)
  if (!item) return
  const dress = await ensureDress()
  if (!dress.owned.includes(itemId)) {
    await db.adventureMeta.put({ key: META_DRESS, value: { ...dress, owned: [...dress.owned, itemId] } })
  }
  void now
}

// ================= 每日宝箱 =================

export interface ChestStatus {
  date: string
  /** 是否已可开启（今日已签到 + 今日有效答题 ≥ 10） */
  available: boolean
  /** 是否已领取 */
  claimed: boolean
  record?: ChestRecord
  reasons: string[]
  progressAnswers: number
  requiredAnswers: number
}

export async function getChestStatus(date: string = localDateStr()): Promise<ChestStatus> {
  const [day, rec] = await Promise.all([db.rewardDays.get(date), db.chests.get(date)])
  const answers = day?.answerIds.length ?? 0
  const reasons: string[] = []
  if (!day?.checkedInAt) reasons.push('今日还未签到')
  if (answers < CHEST_REQUIRED_ANSWERS) reasons.push(`今日有效答题还差 ${CHEST_REQUIRED_ANSWERS - answers} 道`)
  const claimed = !!rec
  return { date, available: reasons.length === 0 && !claimed, claimed, record: rec, reasons, progressAnswers: answers, requiredAnswers: CHEST_REQUIRED_ANSWERS }
}

/** 按公开权重随机抽一个宝箱奖励 */
export function rollChestReward(rand: number): ChestRewardDef {
  const total = CHEST_REWARDS.reduce((s, r) => s + r.weight, 0)
  let x = ((rand % 1) + 1) % 1 * total
  for (const r of CHEST_REWARDS) {
    x -= r.weight
    if (x < 0) return r
  }
  return CHEST_REWARDS[CHEST_REWARDS.length - 1]
}

/**
 * 开启每日宝箱：每天只能一次；奖励真实写入（积分走同一账本且受每日积分上限约束；装扮/皮肤写入拥有列表）。
 * 若随机到的皮肤/装扮已拥有，则转换为等值积分奖励（也不能超过每日上限）。
 */
export async function openChest(now: number = Date.now()): Promise<{ ok: boolean; reward: ChestReward; message: string; pointsAwarded: number }> {
  const date = localDateStr(new Date(now))
  const tables = [db.chests, db.rewardDays, db.rewardLedger, db.adventureMeta, db.pets, db.rewardAchievements, db.meta]
  let out = { ok: false, reward: { type: 'points', id: '0', name: '', rarity: 'common', points: 0 } as ChestReward, message: '', pointsAwarded: 0 }
  await (db.transaction as any)('rw', tables, async () => {
    const existing = await db.chests.get(date)
    if (existing) { out = { ok: false, reward: existing.reward, message: '今天的宝箱已经开过了，明天再来', pointsAwarded: 0 }; return }
    const day = await db.rewardDays.get(date)
    const answers = day?.answerIds.length ?? 0
    if (!day?.checkedInAt || answers < CHEST_REQUIRED_ANSWERS) {
      throw new Error(`开启宝箱的条件还没满足：今日签到${day?.checkedInAt ? '✅' : '❌'}，今日有效答题 ${answers}/${CHEST_REQUIRED_ANSWERS}`)
    }
    const def = rollChestReward(Math.random())
    const ledger = await db.rewardLedger.toArray()
    let balance = ledger.reduce((s, e) => s + e.delta, 0)
    const dailyEarned = day.earned ?? 0
    const room = Math.max(0, 100 - dailyEarned)
    let reward: ChestReward = { type: def.type, id: def.id, name: def.name, rarity: def.rarity }
    let pointsAwarded = 0
    const msgs: string[] = []

    if (def.type === 'points') pointsAwarded = Number(def.id) || 0
    else if (def.type === 'skin') {
      const pet = await ensurePet()
      if (pet.unlockedSkins.includes(def.id)) { pointsAwarded = 10; msgs.push('皮肤已拥有，转为 +10 积分') }
      else {
        await db.pets.put({ ...pet, unlockedSkins: [...pet.unlockedSkins, def.id] })
        const dress = await ensureDress()
        if (!dress.owned.includes(def.id)) await db.adventureMeta.put({ key: META_DRESS, value: { ...dress, owned: [...dress.owned, def.id], petSkin: def.id } })
        msgs.push('已解锁新宠物皮肤！')
      }
    } else {
      const dress = await ensureDress()
      if (dress.owned.includes(def.id)) { pointsAwarded = 10; msgs.push('装扮已拥有，转为 +10 积分') }
      else {
        await db.adventureMeta.put({ key: META_DRESS, value: { ...dress, owned: [...dress.owned, def.id] } })
        msgs.push('已解锁新装扮！')
      }
    }

    if (pointsAwarded > 0) {
      const delta = Math.min(pointsAwarded, room)
      pointsAwarded = delta
      if (delta > 0) {
        const entry = { id: newId('pt'), date, at: now, type: 'chest' as const, delta, note: `每日宝箱：${reward.type === 'points' ? reward.name : reward.name + '（重复补偿）'}` + (delta < (Number(def.id) || 10) ? `（已达每日积分上限 100，本次到账 ${delta}）` : ''), balanceAfter: balance + delta }
        await db.rewardLedger.add(entry)
        balance += delta
        day.earned = dailyEarned + delta
        await db.rewardDays.put(day)
        msgs.push(`+${delta} 积分`)
      } else {
        msgs.push('今日积分已达上限，积分未到账')
      }
    }
    reward.points = pointsAwarded || undefined
    const rec: ChestRecord = { date, openedAt: now, reward }
    await db.chests.add(rec)
    // 勋章
    const ach = await db.rewardAchievements.get('chest-first')
    if (!ach) await db.rewardAchievements.add({ id: 'chest-first', title: '开箱达人', unlockedAt: now })
    out = { ok: true, reward, message: `宝箱奖励：${def.name}${msgs.length ? ' · ' + msgs.join('，') : ''}`, pointsAwarded }
  })
  return out
}

// ================= 每日挑战赛 =================

export interface ChallengeStatus {
  challenge: DailyChallenge
  /** 今天是否已生成 */
  started: boolean
  finished: boolean
  claimed: boolean
  /** 历史最高分（所有日期里的最高 score） */
  bestScore: number
  /** 历史最高连击 */
  bestCombo: number
  secondsLeft: number
  history: DailyChallenge[]
}

function challengeQuestions(all: Question[], date: string): Question[] {
  // 只选可自动判分的题（单选/多选/判断，且已确认答案）
  const pool = all.filter((q) => (q.type === 'single' || q.type === 'multiple' || q.type === 'judge') && q.verificationStatus !== 'unverified' && q.correctAnswer.trim())
  const seed = hashSeed('challenge:' + date)
  return seededShuffle(pool, seed).slice(0, DAILY_CHALLENGE_SIZE)
}

export async function getChallengeStatus(date: string = localDateStr()): Promise<ChallengeStatus> {
  let c = await db.challenges.get(date)
  const history = (await db.challenges.toArray()).sort((a, b) => (a.date < b.date ? 1 : -1))
  const bestScore = history.reduce((m, x) => Math.max(m, x.score), 0)
  const bestCombo = history.reduce((m, x) => Math.max(m, x.maxCombo), 0)
  if (!c) {
    c = { date, questionIds: [], correctIds: [], wrongIds: [], combo: 0, maxCombo: 0, score: 0, attempts: 0 }
  }
  const total = c.questionIds.length
  const answered = c.correctIds.length + c.wrongIds.length
  const started = c.questionIds.length > 0
  const finished = started && (answered >= total || c.finishedAt !== undefined)
  const elapsed = c.startedAt ? Date.now() - c.startedAt : 0
  const secondsLeft = c.startedAt ? Math.max(0, Math.ceil(DAILY_CHALLENGE_SECONDS - elapsed / 1000)) : DAILY_CHALLENGE_SECONDS
  return { challenge: c, started, finished, claimed: !!c.rewardClaimed, bestScore, bestCombo, secondsLeft, history }
}

/** 开始/重开今日挑战：每天题目固定（按日期种子），重开只重置当天进度，不换题 */
export async function startChallenge(now: number = Date.now()): Promise<DailyChallenge> {
  const date = localDateStr(new Date(now))
  let c = await db.challenges.get(date)
  if (!c || c.questionIds.length === 0) {
    const all = await db.questions.toArray()
    const qs = challengeQuestions(all, date)
    c = { date, questionIds: qs.map((q) => q.id), correctIds: [], wrongIds: [], combo: 0, maxCombo: 0, score: 0, attempts: 0 }
  }
  // 重新开始（保留 rewardClaimed，避免重开后重复领奖）
  const updated: DailyChallenge = { ...c, correctIds: [], wrongIds: [], combo: 0, maxCombo: 0, score: 0, attempts: 0, startedAt: now, finishedAt: undefined, rewardClaimed: c.rewardClaimed }
  await db.challenges.put(updated)
  return updated
}

/** 提交一道挑战答案：判分、连击、得分；同一题重复作答不重复得分；完成后自动结算一次奖励 */
export async function answerChallenge(questionId: string, userAnswer: string, now: number = Date.now()): Promise<{
  correct: boolean; combo: number; score: number; finished: boolean; already: boolean; rewardPoints: number; correctAnswer: string
}> {
  const date = localDateStr(new Date(now))
  const c = await db.challenges.get(date)
  if (!c || c.startedAt === undefined) throw new Error('今日挑战还没有开始')
  if (!c.questionIds.includes(questionId)) throw new Error('这道题不在今天的挑战里')
  const q = await db.questions.get(questionId)
  if (!q) throw new Error('题目不存在')
  const ua = userAnswer.trim()
  const ca = q.correctAnswer.trim()
  const norm = (s: string) => Array.from(new Set((s.toUpperCase().match(/[A-H]/g) ?? []))).sort().join('')
  const judge = q.type === 'judge' ? (s: string) => (/^(对|正确|√|✓|true|是)$/i.test(s.trim()) ? '对' : /^(错|错误|×|✗|false|否)$/i.test(s.trim()) ? '错' : s.trim()) : (s: string) => norm(s)
  const correct = judge(ua) === judge(ca)
  const already = c.correctIds.includes(questionId) || c.wrongIds.includes(questionId)
  let rewardPoints = 0
  if (!already) {
    c.attempts += 1
    if (correct) {
      c.correctIds.push(questionId)
      c.combo += 1
      c.maxCombo = Math.max(c.maxCombo, c.combo)
      // 连击加权：基础 10 分 + 连击奖励（每连击 +2，最多 +18）
      c.score += 10 + Math.min(c.combo - 1, 9) * 2
    } else {
      c.wrongIds.push(questionId)
      c.combo = 0
    }
    const total = c.questionIds.length
    if (c.correctIds.length + c.wrongIds.length >= total) c.finishedAt = now
    await db.challenges.put(c)
    // 勋章：首次完成挑战 / 10 连击
    if (c.finishedAt) await grantMedal('challenge-first', undefined, now).catch(() => {})
    if (c.maxCombo >= 10) await grantMedal('combo-10', undefined, now).catch(() => {})
    // 完成全部题目后发放一次奖励（走统一账本与每日上限）
    if (c.finishedAt && !c.rewardClaimed) {
      rewardPoints = await settleChallengeReward(date, now)
    }
  }
  return { correct, combo: c.combo, score: c.score, finished: c.finishedAt !== undefined, already, rewardPoints, correctAnswer: ca }
}

/** 挑战完成奖励：每天只能领一次（完整挑战奖励），受每日积分上限约束 */
async function settleChallengeReward(date: string, now: number): Promise<number> {
  let awarded = 0
  const tables = [db.challenges, db.rewardDays, db.rewardLedger]
  await (db.transaction as any)('rw', tables, async () => {
    const c = await db.challenges.get(date)
    if (!c || c.rewardClaimed) return
    const day = (await db.rewardDays.get(date)) ?? { date, answerIds: [], reviewedIds: [], claimed: {}, streakMilestones: [], earned: 0, updatedAt: now }
    const room = Math.max(0, 100 - (day.earned ?? 0))
    awarded = Math.min(DAILY_CHALLENGE_REWARD_POINTS, room)
    const ledger = await db.rewardLedger.toArray()
    const balance = ledger.reduce((s, e) => s + e.delta, 0)
    if (awarded > 0) {
      await db.rewardLedger.add({ id: newId('pt'), date, at: now, type: 'challenge', delta: awarded, note: `每日挑战赛奖励（完成 ${c.questionIds.length} 题）` + (awarded < DAILY_CHALLENGE_REWARD_POINTS ? `（每日积分上限，本次到账 ${awarded}）` : ''), balanceAfter: balance + awarded })
      day.earned = (day.earned ?? 0) + awarded
      day.updatedAt = now
      await db.rewardDays.put(day)
    }
    c.rewardClaimed = true
    await db.challenges.put(c)
  })
  return awarded
}

/** 挑战时间到：结束挑战（未答完不能领完整奖励） */
export async function timeoutChallenge(now: number = Date.now()): Promise<void> {
  const date = localDateStr(new Date(now))
  const c = await db.challenges.get(date)
  if (!c) return
  if (!c.finishedAt) { c.finishedAt = now; await db.challenges.put(c) }
}

// ================= 知识冒险地图 =================

/** 计算一门课程的冒险地图（从真实答题历史/错题实时派生，不修改成绩） */
/**
 * v1.4.0 每门课程的关卡主题：内置课程用课程专属主题（互不相同、只在本课程题库内生效），
 * 自建/测试等未匹配课程回退到通用知识点推断（旧行为）。
 */
async function buildNormalLevels(courseId: string, questions: Question[], history: { questionId: string; isCorrect: boolean; pending?: boolean }[]) {
  const course = await db.courses.get(courseId)
  const courseName = course?.name ?? ''
  const topicSet = topicSetOf(courseName)
  const everCorrect = new Set<string>()
  const answered = new Set<string>()
  for (const a of history) {
    if (a.pending) continue
    answered.add(a.questionId)
    if (a.isCorrect) everCorrect.add(a.questionId)
  }
  const classify = (q: Question) => (topicSet ? (classifyByCourse(q, courseName) ?? UNCATEGORIZED) : inferKnowledgePoint(q))
  const byKp = new Map<string, Question[]>()
  for (const q of questions) {
    const kp = classify(q)
    if (!byKp.has(kp)) byKp.set(kp, [])
    byKp.get(kp)!.push(q)
  }
  // 课程专属：按规则里定义的顺序排主题（综合与拓展放最后）；通用：按名字排序（旧行为）
  const uncategorizedQs = topicSet ? [] : (byKp.get(UNCATEGORIZED) ?? [])
  let kps: string[]
  if (topicSet) {
    const order = courseTopicLabels(courseName)
    const known = Array.from(byKp.keys()).filter((k) => k !== topicSet.fallback)
    known.sort((a, b) => {
      const ia = order.indexOf(a), ib = order.indexOf(b)
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib)
    })
    kps = [...known, ...(byKp.has(topicSet.fallback) ? [topicSet.fallback] : [])]
  } else {
    kps = Array.from(byKp.keys()).filter((k) => k !== UNCATEGORIZED).sort()
  }
  const levels: MapLevelState[] = []
  let prevCompleted = true
  kps.forEach((kp, idx) => {
    const qs = byKp.get(kp) ?? []
    const ids = qs.map((q) => q.id)
    const correctIds = ids.filter((id) => everCorrect.has(id))
    const answeredIds = ids.filter((id) => answered.has(id))
    const required = Math.max(1, Math.ceil(ids.length * 0.6))
    const completed = correctIds.length >= required
    const unlocked = idx === 0 ? true : prevCompleted
    levels.push({
      key: `kp:${kp}`, kind: 'normal', title: kp, knowledgePoint: kp, questionIds: ids, correctIds, answeredIds,
      total: ids.length, correct: correctIds.length, answered: answeredIds.length,
      progress: ids.length ? correctIds.length / ids.length : 0, requiredCorrect: required, unlocked, completed,
      unlockHint: idx === 0 ? '第一关，直接挑战' : `完成上一关「${kps[idx - 1]}」后解锁`,
    })
    prevCompleted = completed
  })
  return { levels, uncategorizedQs, everCorrect, answered }
}

export async function getCourseMap(courseId: string): Promise<CourseMapState> {
  const [questions, history, wrongs] = await Promise.all([
    db.questions.where('courseId').equals(courseId).toArray(),
    db.answerHistory.where('courseId').equals(courseId).toArray(),
    db.wrongQuestions.where('courseId').equals(courseId).toArray(),
  ])
  // 每道题：是否答对过（历史里有 isCorrect=true 且非 pending）、最近一次是否答对
  const everCorrect = new Set<string>()
  const answered = new Set<string>()
  for (const a of history) {
    if (a.pending) continue
    answered.add(a.questionId)
    if (a.isCorrect) everCorrect.add(a.questionId)
  }
  const built = await buildNormalLevels(courseId, questions, history)
  const levels = built.levels
  const uncategorizedQs = built.uncategorizedQs

  // 记录关卡完成状态到 mapProgress（只写进度，不改答题数据）
  const existing = await db.mapProgress.where('courseId').equals(courseId).toArray()
  const existingMap = new Map(existing.map((p) => [p.levelKey, p]))

  // 困难关卡：本课程错题（未掌握优先）作为特殊挑战
  const wrongIds = wrongs.map((w) => w.questionId).filter((id) => questions.some((q) => q.id === id))
  const wrongCorrect = wrongIds.filter((id) => everCorrect.has(id))
  const hardLevel: MapLevelState = {
    key: 'wrong', kind: 'wrong', title: '错题挑战', knowledgePoint: '错题',
    questionIds: wrongIds, correctIds: wrongCorrect, answeredIds: wrongIds.filter((id) => answered.has(id)),
    total: wrongIds.length, correct: wrongCorrect.length, answered: wrongIds.filter((id) => answered.has(id)).length,
    progress: wrongIds.length ? wrongCorrect.length / wrongIds.length : 0, requiredCorrect: Math.max(1, Math.ceil(wrongIds.length * 0.6)),
    unlocked: wrongIds.length > 0, completed: wrongIds.length > 0 && wrongCorrect.length >= Math.max(1, Math.ceil(wrongIds.length * 0.6)),
    unlockHint: wrongIds.length > 0 ? `错题本里有 ${wrongIds.length} 道错题，答对其中 ${Math.max(1, Math.ceil(wrongIds.length * 0.6))} 道通关` : '暂无错题，答题出错后会在这里出现挑战',
  }
  // 困难关卡：从普通关卡中挑「正确率最低」的一个知识点再测（题数最多 15）
  const normalAll = levels.length > 0
  const hardest = [...levels].sort((a, b) => (a.correct / Math.max(1, a.total)) - (b.correct / Math.max(1, b.total)))[0]
  const hardQuestionIds = hardest ? [...hardest.questionIds].slice(0, 15) : []
  const hardCorrect = hardQuestionIds.filter((id) => everCorrect.has(id))
  const diffLevel: MapLevelState = {
    key: 'hard', kind: 'hard', title: hardest ? `困难关 · ${hardest.title}` : '困难关',
    knowledgePoint: hardest?.knowledgePoint ?? '', questionIds: hardQuestionIds, correctIds: hardCorrect,
    answeredIds: hardQuestionIds.filter((id) => answered.has(id)), total: hardQuestionIds.length, correct: hardCorrect.length,
    answered: hardQuestionIds.filter((id) => answered.has(id)).length,
    progress: hardQuestionIds.length ? hardCorrect.length / hardQuestionIds.length : 0,
    requiredCorrect: Math.max(1, Math.ceil(hardQuestionIds.length * 0.8)),
    unlocked: normalAll && levels.some((l) => l.completed),
    completed: hardQuestionIds.length > 0 && hardCorrect.length >= Math.max(1, Math.ceil(hardQuestionIds.length * 0.8)),
    unlockHint: '任意完成一个普通关卡后解锁；要求答对 80% 的题',
  }
  // 最终挑战：本课程所有题随机 20 题（用稳定种子），要求答对 80%
  const finalSeed = hashSeed('final:' + courseId)
  const finalQs = seededShuffle(questions, finalSeed).slice(0, Math.min(20, questions.length))
  const finalIds = finalQs.map((q) => q.id)
  const finalCorrect = finalIds.filter((id) => everCorrect.has(id))
  const finalReq = Math.max(1, Math.ceil(finalIds.length * 0.8))
  const finalLevel: MapLevelState = {
    key: 'final', kind: 'final', title: '最终挑战', knowledgePoint: '综合',
    questionIds: finalIds, correctIds: finalCorrect, answeredIds: finalIds.filter((id) => answered.has(id)),
    total: finalIds.length, correct: finalCorrect.length, answered: finalIds.filter((id) => answered.has(id)).length,
    progress: finalIds.length ? finalCorrect.length / finalIds.length : 0, requiredCorrect: finalReq,
    unlocked: levels.length > 0 && levels.every((l) => l.completed),
    completed: finalIds.length > 0 && finalCorrect.length >= finalReq,
    unlockHint: `完成本课程全部普通关卡后解锁；要求答对 ${finalReq}/${finalIds.length} 题`,
  }
  const all: MapLevelState[] = [...levels, hardLevel, diffLevel, finalLevel]

  // 持久化进度（仅记录，若有变化才写）
  for (const l of all) {
    const cur = existingMap.get(l.key)
    const completed = l.completed
    if (!cur) {
      if (l.completed || l.correct > 0) {
        await db.mapProgress.add({ id: `${courseId}:${l.key}`, courseId, levelKey: l.key, kind: l.kind, clearedIds: l.correctIds, completed, completedAt: completed ? Date.now() : undefined })
      }
    } else if (cur.completed !== completed || cur.clearedIds.length !== l.correctIds.length) {
      await db.mapProgress.put({ ...cur, clearedIds: l.correctIds, completed, completedAt: completed ? (cur.completedAt ?? Date.now()) : undefined })
    }
  }
  // 课程通关：全部普通关卡 + 最终挑战完成 → 专属通关勋章
  const courseCleared = levels.length > 0 && levels.every((l) => l.completed) && finalLevel.completed
  if (courseCleared) {
    const course = await db.courses.get(courseId)
    if (course) await grantMedal(courseMedalId(courseId), courseMedalTitle(course.name)).catch(() => {})
  }
  // 冒险启程：任意一个关卡完成
  if (all.some((l) => l.completed)) await grantMedal('map-clear-1').catch(() => {})

  return {
    courseId, levels, uncategorized: { questionIds: uncategorizedQs.map((q) => q.id), correctIds: uncategorizedQs.filter((q) => everCorrect.has(q.id)).map((q) => q.id) },
    finalCompleted: finalLevel.completed,
    normalCompleted: levels.filter((l) => l.completed).length,
    normalTotal: levels.length,
  }
}

/** 冒险关卡要刷的题（按关卡）：从该关卡题里抽取，未答对优先 */
export async function levelQuestions(courseId: string, levelKey: string): Promise<string[]> {
  // 重新计算完整列表（含 hard/final/wrong）
  const full = await computeFullLevels(courseId)
  const lvl = full.find((l) => l.key === levelKey)
  return lvl ? lvl.questionIds : []
}

async function computeFullLevels(courseId: string): Promise<MapLevelState[]> {
  // 复用 getCourseMap 内部结果：重新调用并把四个类别的关卡都返回（getCourseMap 只返回普通关卡）
  const [questions, history, wrongs] = await Promise.all([
    db.questions.where('courseId').equals(courseId).toArray(),
    db.answerHistory.where('courseId').equals(courseId).toArray(),
    db.wrongQuestions.where('courseId').equals(courseId).toArray(),
  ])
  const everCorrect = new Set<string>(); const answered = new Set<string>()
  for (const a of history) { if (a.pending) continue; answered.add(a.questionId); if (a.isCorrect) everCorrect.add(a.questionId) }
  const built = await buildNormalLevels(courseId, questions, history)
  const levels = built.levels
  void everCorrect; void answered
  const wrongIds = wrongs.map((w) => w.questionId).filter((id) => questions.some((q) => q.id === id))
  levels.push({ key: 'wrong', kind: 'wrong', title: '错题挑战', knowledgePoint: '错题', questionIds: wrongIds, correctIds: wrongIds.filter((id) => everCorrect.has(id)), answeredIds: wrongIds.filter((id) => answered.has(id)), total: wrongIds.length, correct: wrongIds.filter((id) => everCorrect.has(id)).length, answered: wrongIds.filter((id) => answered.has(id)).length, progress: 0, requiredCorrect: Math.max(1, Math.ceil(wrongIds.length * 0.6)), unlocked: wrongIds.length > 0, completed: false, unlockHint: '' })
  const hardest = [...levels].filter((l) => l.kind === 'normal').sort((a, b) => (a.correct / Math.max(1, a.total)) - (b.correct / Math.max(1, b.total)))[0]
  const hardIds = hardest ? [...hardest.questionIds].slice(0, 15) : []
  levels.push({ key: 'hard', kind: 'hard', title: hardest ? `困难关 · ${hardest.title}` : '困难关', knowledgePoint: hardest?.knowledgePoint ?? '', questionIds: hardIds, correctIds: hardIds.filter((id) => everCorrect.has(id)), answeredIds: hardIds.filter((id) => answered.has(id)), total: hardIds.length, correct: hardIds.filter((id) => everCorrect.has(id)).length, answered: hardIds.filter((id) => answered.has(id)).length, progress: 0, requiredCorrect: Math.max(1, Math.ceil(hardIds.length * 0.8)), unlocked: true, completed: false, unlockHint: '' })
  const finalQs = seededShuffle(questions, hashSeed('final:' + courseId)).slice(0, Math.min(20, questions.length))
  const finalIds = finalQs.map((q) => q.id)
  levels.push({ key: 'final', kind: 'final', title: '最终挑战', knowledgePoint: '综合', questionIds: finalIds, correctIds: finalIds.filter((id) => everCorrect.has(id)), answeredIds: finalIds.filter((id) => answered.has(id)), total: finalIds.length, correct: finalIds.filter((id) => everCorrect.has(id)).length, answered: finalIds.filter((id) => answered.has(id)).length, progress: 0, requiredCorrect: Math.max(1, Math.ceil(finalIds.length * 0.8)), unlocked: true, completed: false, unlockHint: '' })
  return levels
}

/** 首页用：今日待复习错题数 */
export async function getReviewDue(): Promise<{ unmastered: number; dueToday: number }> {
  const [wrongs, days] = await Promise.all([db.wrongQuestions.toArray(), db.rewardDays.toArray()])
  const today = localDateStr()
  const day = days.find((d) => d.date === today)
  const unmastered = wrongs.filter((w) => !w.mastered).length
  // 「待复习」：未掌握错题 优先，今天已复习过的排除
  const done = new Set(day?.reviewedIds ?? [])
  const dueToday = wrongs.filter((w) => !w.mastered && !done.has(w.questionId)).length
  return { unmastered, dueToday: dueToday || unmastered }
}

// ================= AI 学习伙伴 =================

function defaultPartner(now: number = Date.now()): AiPartner {
  return { id: 'me', name: '小鲸', role: 'teacher', messages: [], createdAt: now, updatedAt: now }
}

export async function getAiPartner(): Promise<AiPartner> {
  let p = await metaGet<AiPartner>(db.adventureMeta, META_AI)
  if (!p) { p = defaultPartner(); await metaPut(db.adventureMeta, META_AI, p) }
  return p
}

export async function updateAiPartner(patch: { name?: string; role?: AiRole }): Promise<AiPartner> {
  const p = await getAiPartner()
  const updated: AiPartner = { ...p, ...(patch.name !== undefined ? { name: patch.name.trim().slice(0, 12) || p.name } : {}), ...(patch.role ? { role: patch.role } : {}), updatedAt: Date.now() }
  await metaPut(db.adventureMeta, META_AI, updated)
  return updated
}

export async function clearAiMessages(): Promise<AiPartner> {
  const p = await getAiPartner()
  const updated = { ...p, messages: [], updatedAt: Date.now() }
  await metaPut(db.adventureMeta, META_AI, updated)
  return updated
}

export interface AiContext {
  kind: 'wrong' | 'exam' | 'short' | 'free'
  question?: string
  options?: string[]
  userAnswer?: string
  correctAnswer?: string
  explanation?: string
  courseName?: string
}

function buildContextBlock(ctx?: AiContext): string {
  if (!ctx) return ''
  const parts: string[] = []
  if (ctx.courseName) parts.push(`课程：${ctx.courseName}`)
  if (ctx.question) parts.push(`题目：${ctx.question}`)
  if (ctx.options?.length) parts.push('选项：\n' + ctx.options.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join('\n'))
  if (ctx.userAnswer) parts.push(`我的作答：${ctx.userAnswer}`)
  if (ctx.correctAnswer) parts.push(`参考答案/解析（来自题库，不一定经过官方核实）：${ctx.correctAnswer}`)
  if (ctx.explanation) parts.push(`题库解析：${ctx.explanation}`)
  return parts.length ? '\n\n【题目上下文】\n' + parts.join('\n') : ''
}

/**
 * 与 AI 学习伙伴对话：复用现有 DeepSeek 配置（ai.ts 的 localStorage 设置，不重复要求填 Key）。
 * AI 不可用（未配置 Key / 网络失败 / 超时）时抛出带说明的错误，由界面降级显示，不影响其它功能。
 */
export async function chatWithAi(partner: AiPartner, userText: string, ctx?: AiContext): Promise<{ partner: AiPartner; reply: string }> {
  const settings = loadAiSettings()
  if (!settings.apiKey.trim()) {
    throw new Error('还没有配置 DeepSeek API Key：请到「我的 → AI 辅导」填写一次即可，学习功能不受影响。')
  }
  const text = userText.trim()
  if (!text) throw new Error('请输入想问的内容')
  const system = `${AI_ROLE_PROMPTS[partner.role]}${AI_SYSTEM_NOTE}`
  const history = partner.messages.slice(-8).map((m) => ({ role: m.role, content: m.content }))
  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: system + buildContextBlock(ctx) },
    ...history,
    { role: 'user', content: text },
  ]
  let reply: string
  try {
    reply = await callDeepSeek(messages, settings)
  } catch (e) {
    throw new Error(`AI 暂时不可用：${e instanceof Error ? e.message : '未知错误'}（其它学习功能不受影响）`)
  }
  const now = Date.now()
  const newMessages: AiMessage[] = [
    ...partner.messages,
    { role: 'user' as const, content: text, at: now },
    { role: 'assistant' as const, content: reply, at: now },
  ]
  const updated: AiPartner = {
    ...partner,
    messages: newMessages.slice(-40),
    updatedAt: now,
  }
  await metaPut(db.adventureMeta, META_AI, updated)
  return { partner: updated, reply }
}

// ================= 年度报告 =================

export async function buildYearReport(year: number = new Date().getFullYear()): Promise<YearReport> {
  const [courses, questions, history, wrongs, days, achievements, pet, rewardSummary] = await Promise.all([
    db.courses.toArray(), db.questions.toArray(), db.answerHistory.toArray(), db.wrongQuestions.toArray(),
    db.rewardDays.toArray(), db.rewardAchievements.toArray(), db.pets.get('me'), getRewardSummary(),
  ])
  const start = new Date(year, 0, 1).getTime()
  const end = new Date(year + 1, 0, 1).getTime()
  const inYear = history.filter((a) => a.answeredAt >= start && a.answeredAt < end)
  const judged = inYear.filter((a) => !a.pending)
  const distinctQ = new Set(judged.map((a) => a.questionId))
  const studyDates = new Set<string>()
  for (const a of judged) studyDates.add(localDateStr(new Date(a.answeredAt)))
  for (const d of days) if (d.date.startsWith(String(year)) && d.checkedInAt) studyDates.add(d.date)

  // 最擅长课程：本年度 judged 正确率最高（至少 10 题）
  const byCourse = new Map<string, { total: number; correct: number }>()
  for (const a of judged) {
    const c = byCourse.get(a.courseId) ?? { total: 0, correct: 0 }
    c.total += 1
    if (a.isCorrect) c.correct += 1
    byCourse.set(a.courseId, c)
  }
  const courseName = (id: string) => courses.find((c) => c.id === id)?.name ?? '已删除课程'
  let bestCourse: YearReport['bestCourse'] = null
  for (const [cid, s] of byCourse) {
    if (s.total < 10) continue
    const rate = Math.round((s.correct / s.total) * 100)
    if (!bestCourse || rate > bestCourse.rate) bestCourse = { id: cid, name: courseName(cid), rate, answered: s.total }
  }
  // 最薄弱知识点：错题错误次数汇总
  const qm = new Map(questions.map((q) => [q.id, q]))
  const kpWrong = new Map<string, number>()
  for (const w of wrongs) {
    const q = qm.get(w.questionId); if (!q) continue
    const kp = inferKnowledgePoint(q)
    kpWrong.set(kp, (kpWrong.get(kp) ?? 0) + w.errorCount)
  }
  let weakestPoint: YearReport['weakestPoint'] = null
  for (const [name, n] of kpWrong) if (!weakestPoint || n > weakestPoint.wrong) weakestPoint = { name, wrong: n }
  // 每月答题趋势
  const trend = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, answers: 0 }))
  for (const a of judged) { const m = new Date(a.answeredAt).getMonth(); if (inYear.includes(a)) trend[m].answers += 1 }
  const medals = achievements.map((a) => ({ id: a.id, title: a.title, at: a.unlockedAt })).sort((a, b) => a.at - b.at)
  const petStage = pet ? petStageOf(pet.exp) : null
  return {
    year, generatedAt: Date.now(), totalAnswers: distinctQ.size, totalDays: studyDates.size, bestCourse, weakestPoint,
    trend, medals, level: { name: rewardSummary.level.name, points: rewardSummary.totalPoints }, totalPoints: rewardSummary.totalPoints,
    pet: pet && petStage ? { name: pet.name, emoji: PET_SPECIES[pet.species].emoji, artSpecies: pet.artSpecies ?? defaultArtOf(pet.species), customArt: pet.customArt, stage: petStage.name, exp: pet.exp } : null,
    totalCheckins: days.filter((d) => d.date.startsWith(String(year)) && d.checkedInAt).length,
    streak: computeStreak(days.filter((d) => d.checkedInAt).map((d) => d.date), localDateStr()),
  }
}

/** 生成年度报告的分享图（canvas → PNG dataURL），字体用系统字体，不联网 */
export function renderReportImage(report: YearReport): string {
  const W = 720, H = 1020
  const canvas = document.createElement('canvas')
  canvas.width = W; canvas.height = H
  const g = canvas.getContext('2d')!
  const grad = g.createLinearGradient(0, 0, W, H)
  grad.addColorStop(0, '#1e3a8a'); grad.addColorStop(0.55, '#4c1d95'); grad.addColorStop(1, '#831843')
  g.fillStyle = grad; g.fillRect(0, 0, W, H)
  // 装饰圆
  g.fillStyle = 'rgba(255,255,255,0.07)'
  g.beginPath(); g.arc(620, 90, 160, 0, Math.PI * 2); g.fill()
  g.beginPath(); g.arc(60, 930, 140, 0, Math.PI * 2); g.fill()
  g.fillStyle = '#ffffff'
  g.font = '700 44px "PingFang SC","Microsoft YaHei",sans-serif'
  g.fillText(`${report.year} 年度学习报告`, 48, 100)
  g.font = '400 20px "PingFang SC","Microsoft YaHei",sans-serif'
  g.fillStyle = 'rgba(255,255,255,0.8)'
  g.fillText('广开智能答题助手 · 学习冒险乐园', 48, 136)
  // 统计卡片
  const cards: [string, string][] = [
    ['累计答题（不同题）', `${report.totalAnswers} 题`],
    ['学习天数', `${report.totalDays} 天`],
    ['当前等级', report.level.name],
    ['积分余额', `${report.totalPoints}`],
  ]
  cards.forEach(([label, val], i) => {
    const x = 48 + (i % 2) * 316, y = 180 + Math.floor(i / 2) * 120
    g.fillStyle = 'rgba(255,255,255,0.14)'; roundRect(g, x, y, 300, 100, 20); g.fill()
    g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = '400 18px "PingFang SC",sans-serif'; g.fillText(label, x + 20, y + 36)
    g.fillStyle = '#ffffff'; g.font = '700 34px "PingFang SC",sans-serif'; g.fillText(val, x + 20, y + 80)
  })
  let y = 440
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.font = '600 22px "PingFang SC",sans-serif'
  g.fillText(`最擅长课程：${report.bestCourse ? `${report.bestCourse.name}（正确率 ${report.bestCourse.rate}%，答 ${report.bestCourse.answered} 题）` : '样本不足，继续加油'}`, 48, y); y += 40
  g.fillText(`最薄弱知识点：${report.weakestPoint ? `${report.weakestPoint.name}（累计错 ${report.weakestPoint.wrong} 次）` : '暂无错题记录'}`, 48, y); y += 40
  g.fillText(`宠物：${report.pet ? `${report.pet.name}（${report.pet.stage}，经验 ${report.pet.exp}）` : '还没有开始养'}`, 48, y); y += 40
  g.fillText(`年度签到：${report.totalCheckins} 天 · 当前连续 ${report.streak} 天`, 48, y); y += 60
  // 勋章
  g.font = '600 22px "PingFang SC",sans-serif'; g.fillText(`已获得勋章 ${report.medals.length} 枚`, 48, y); y += 34
  g.font = '400 18px "PingFang SC",sans-serif'; g.fillStyle = 'rgba(255,255,255,0.85)'
  const medalsText = report.medals.slice(0, 8).map((m) => `🏅 ${m.title}`).join('   ')
  wrapText(g, medalsText || '还没有勋章，新的一年继续努力', 48, y, W - 96, 30, 3)
  // 底部
  g.fillStyle = 'rgba(255,255,255,0.6)'; g.font = '400 16px "PingFang SC",sans-serif'
  g.fillText(`生成于 ${new Date(report.generatedAt).toLocaleString('zh-CN')}`, 48, H - 40)
  return canvas.toDataURL('image/png')
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath()
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath()
}

function wrapText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lineH: number, maxLines: number): void {
  const chars = Array.from(text)
  let line = ''
  let ly = y
  let lines = 0
  for (const ch of chars) {
    const test = line + ch
    if (g.measureText(test).width > maxW && line) {
      g.fillText(line, x, ly); ly += lineH; lines++
      if (lines >= maxLines) return
      line = ch
    } else line = test
  }
  if (line) g.fillText(line, x, ly)
}

// ================= 供 UI 使用的常量再导出 =================

export {
  MEDALS, RARITY_LABELS, PET_STAGES, PET_SPECIES, PET_SKINS, PET_ART_SPECIES, defaultArtOf, PET_INTERACTIONS, PET_EXPRESSIONS, PET_ACTION_BY_INTERACTION, CHEST_REWARDS, CHEST_REQUIRED_ANSWERS,
  DRESS_ITEMS, DAILY_CHALLENGE_SIZE, DAILY_CHALLENGE_SECONDS, DAILY_CHALLENGE_REWARD_POINTS, AI_ROLE_PROMPTS, AI_ROLE_LABELS, DRESS_SLOT_LABELS,
}
export type { PetState, PetSpecies, ChestRecord, ChestReward, ChestRewardDef, DailyChallenge, MapLevelState, CourseMapState, DressProfile, DressItem, AiPartner, AiRole, AiMessage, YearReport }
