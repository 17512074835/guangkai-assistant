/** 学习冒险乐园（v0.9.0）：宠物、宝箱、冒险地图、每日挑战、勋章、装扮、AI 伙伴、年度报告的数据模型与常量 */

// ---------------- 电子宠物 ----------------

export type PetSpecies = 'mochi' | 'jiaolong' | 'fenghuang'

/** 成长阶段：幼崽 → 少年 → 青年 → 成年 */
export type PetStage = 0 | 1 | 2 | 3

export interface PetGrowthLog {
  date: string
  questionIds: string[]
  earnedToday: number
}

export interface PetState {
  id: 'me'
  name: string
  species: PetSpecies
  exp: number
  unlockedSkins: string[]
  skin: string
  interactions: number
  lastPetAt?: number
  /** 最近一次成长（有效答题/复习）的时间，用于「想念」判定 */
  lastGrowthAt?: number
  /** 今日成长防重复记录 */
  growth: PetGrowthLog
  /** 签到经验是否已发（按本地日期） */
  checkinExpDate?: string
  /** v1.2.2 原创卡通形象（cat/dog/rabbit/fox/bear/dragon 等）；缺省按旧 species 显示。仅改外观，不影响等级经验 */
  artSpecies?: string
  /** v1.2.2 自定义上传/手绘宠物图片（dataURL，优先于 artSpecies 显示） */
  customArt?: string
  createdAt: number
}

/** v1.2.2 六种原创卡通形象（仅外观，不改成长数据） */
export const PET_ART_SPECIES: { id: string; name: string; desc: string }[] = [
  { id: 'cat', name: '小猫', desc: '好奇宝宝，喜欢陪你一起看书' },
  { id: 'dog', name: '小狗', desc: '忠诚伙伴，你学习时它在旁边守着' },
  { id: 'rabbit', name: '小兔', desc: '安静乖巧，最爱在书堆里打盹' },
  { id: 'fox', name: '小狐', desc: '机灵鬼，擅长发现易错点' },
  { id: 'bear', name: '小熊', desc: '慢热但踏实，陪你稳稳进步' },
  { id: 'dragon', name: '小龙', desc: '神气的小龙，知识点越学越亮' },
]

/** 旧 species → 默认卡通形象（用于无 artSpecies 的历史宠物） */
export function defaultArtOf(species: string): string {
  if (species === 'jiaolong') return 'dragon'
  if (species === 'fenghuang') return 'fenghuang'
  // 旧版默认「团子」没有专属卡通形象 → 默认显示小猫（外观而已，物种名与成长数据不变）
  return 'cat'
}

export const PET_STAGES: { stage: PetStage; name: string; minExp: number }[] = [
  { stage: 0, name: '幼崽', minExp: 0 },
  { stage: 1, name: '少年', minExp: 60 },
  { stage: 2, name: '青年', minExp: 180 },
  { stage: 3, name: '成年', minExp: 400 },
]

export const PET_SPECIES: Record<PetSpecies, { name: string; emoji: string; desc: string; unlock: string }> = {
  mochi: { name: '团子', emoji: '🐣', desc: '软乎乎的糯米团子，陪你从零开始学习', unlock: '默认拥有' },
  jiaolong: { name: '小蛟龙', emoji: '🐉', desc: '爱学习的蛟龙宝宝，长大后能腾云驾雾', unlock: '宠物达到「青年」阶段解锁' },
  fenghuang: { name: '小凤凰', emoji: '🐦', desc: '浴火重生的凤凰雏鸟，学识越深羽毛越亮', unlock: '累计获得 300 积分解锁' },
}

export interface PetSkinDef {
  id: string
  name: string
  species: PetSpecies
  desc: string
  unlock: 'default' | 'chest' | 'course' | 'stage'
  /** 取得时对应的宠物阶段（unlock=stage 时使用） */
  stage?: PetStage
}

/** 宠物皮肤：只能通过学习/开箱解锁，不支持付费 */
export const PET_SKINS: PetSkinDef[] = [
  { id: 'classic', name: '初始团子', species: 'mochi', desc: '原汁原味的初始模样', unlock: 'default' },
  { id: 'mochi-star', name: '星星团子', species: 'mochi', desc: '带着小星星的团子', unlock: 'chest' },
  { id: 'mochi-scholar', name: '小学霸团子', species: 'mochi', desc: '戴着圆框眼镜的团子', unlock: 'course' },
  { id: 'jiaolong-classic', name: '青鳞小蛟龙', species: 'jiaolong', desc: '青鳞初生的小蛟龙', unlock: 'stage', stage: 2 },
  { id: 'jiaolong-azure', name: '碧海蛟龙', species: 'jiaolong', desc: '碧蓝鳞片的蛟龙', unlock: 'chest' },
  { id: 'fenghuang-classic', name: '涅槃小凤凰', species: 'fenghuang', desc: '金红羽翼的小凤凰', unlock: 'stage', stage: 3 },
  { id: 'fenghuang-gold', name: '金色传说', species: 'fenghuang', desc: '全身金光的凤凰', unlock: 'chest' },
]

export const PET_EXPRESSIONS: { id: string; label: string; emoji: string; needInteractions?: number }[] = [
  { id: 'normal', label: '普通', emoji: '😊' },
  { id: 'happy', label: '开心', emoji: '😄', needInteractions: 1 },
  { id: 'sleepy', label: '犯困', emoji: '😴', needInteractions: 5 },
  { id: 'excited', label: '兴奋', emoji: '🤩', needInteractions: 15 },
  { id: 'blush', label: '害羞', emoji: '😳', needInteractions: 30 },
]

/** 宠物每天最多获得的成长经验（重复刷同一题不重复给） */
export const PET_DAILY_EXP_CAP = 60
export const PET_EXP_PER_ANSWER = 2
export const PET_EXP_PER_REVIEW = 3
export const PET_EXP_PER_CHECKIN = 3

export const PET_INTERACTIONS = [
  { id: 'pet', label: '摸摸头', emoji: '✋', reply: '蹭蹭你的手，发出呼噜声～' },
  { id: 'feed', label: '喂它吃点东西', emoji: '🍙', reply: '啊呜啊呜，吃得津津有味！' },
  { id: 'play', label: '一起玩', emoji: '🎯', reply: '开心地转了个圈圈！' },
  { id: 'study', label: '一起学习', emoji: '📖', reply: '端端正正坐好，陪你一起看书。' },
] as const

export type PetVisualAction = 'idle' | 'happy' | 'sleep' | 'eat' | 'levelup'

/** 互动 → 宠物动作：摸摸头/玩耍 → 开心，喂食 → 进食，一起学习 → 待机看书 */
export const PET_ACTION_BY_INTERACTION: Record<string, PetVisualAction> = {
  pet: 'happy', feed: 'eat', play: 'happy', study: 'idle',
}

/** 宠物成长阶段：返回当前阶段、下一阶段和经验进度 0~1 */
export function petStageOf(exp: number): { stage: PetStage; name: string; minExp: number; next: { name: string; minExp: number } | null; progress: number } {
  let idx = 0
  for (let i = 0; i < PET_STAGES.length; i++) if (exp >= PET_STAGES[i].minExp) idx = i
  const cur = PET_STAGES[idx]
  const next = PET_STAGES[idx + 1] ?? null
  const progress = next ? Math.min(1, Math.max(0, (exp - cur.minExp) / (next.minExp - cur.minExp))) : 1
  return { stage: cur.stage, name: cur.name, minExp: cur.minExp, next, progress }
}

// ---------------- 稀有度与勋章 ----------------

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary'

export const RARITY_LABELS: Record<Rarity, string> = {
  common: '普通', rare: '稀有', epic: '史诗', legendary: '传说',
}

/** 勋章定义：与 rewardAchievements 表中的解锁记录对应（id 一致） */
export interface MedalDef {
  id: string
  title: string
  description: string
  rarity: Rarity
  hidden?: boolean
}

export const MEDALS: MedalDef[] = [
  { id: 'first-checkin', title: '第一次打卡', description: '完成第一次学习签到', rarity: 'common' },
  { id: 'streak-3', title: '连续签到 3 天', description: '连续签到达到 3 天', rarity: 'common' },
  { id: 'streak-7', title: '连续签到 7 天', description: '连续签到达到 7 天', rarity: 'rare' },
  { id: 'streak-30', title: '连续签到 30 天', description: '连续签到达到 30 天', rarity: 'epic' },
  { id: 'answers-100', title: '累计答题 100 题', description: '累计完成 100 道不同的有效答题', rarity: 'common' },
  { id: 'answers-500', title: '累计答题 500 题', description: '累计完成 500 道不同的有效答题', rarity: 'rare' },
  { id: 'answers-1000', title: '累计答题 1000 题', description: '累计完成 1000 道不同的有效答题', rarity: 'epic' },
  { id: 'course-complete', title: '首次完成一门课程的全部题目', description: '某门课程的所有题目都已答过', rarity: 'rare' },
  { id: 'exam-first', title: '首次完成一次模拟考试', description: '完成并交卷第一场模拟考试', rarity: 'common' },
  { id: 'pet-adult', title: '宠物长大啦', description: '把宠物养到「成年」阶段', rarity: 'rare' },
  { id: 'chest-first', title: '开箱达人', description: '第一次开启每日宝箱', rarity: 'common' },
  { id: 'challenge-first', title: '挑战者', description: '第一次完成每日挑战赛', rarity: 'common' },
  { id: 'combo-10', title: '十连击', description: '每日挑战中打出 10 连击', rarity: 'epic' },
  { id: 'map-clear-1', title: '冒险启程', description: '完成任意一个冒险关卡', rarity: 'common' },
  { id: 'map-course-clear', title: '通关大师', description: '完成任意一门课程的全部冒险关卡', rarity: 'epic' },
  { id: 'dress-first', title: '穿搭新手', description: '第一次更换头像框、背景、称号或宠物皮肤', rarity: 'common' },
  { id: 'report-first', title: '年度总结', description: '第一次生成学习年度报告', rarity: 'common' },
  { id: 'hidden-collector', title: '收藏家', description: '解锁 10 枚勋章', rarity: 'legendary', hidden: true },
  { id: 'hidden-early', title: '早鸟学习者', description: '在早上 7 点前完成一次有效答题', rarity: 'rare', hidden: true },
  { id: 'hidden-night', title: '夜猫子', description: '在深夜 23 点后完成一次有效答题', rarity: 'rare', hidden: true },
]

/** 课程专属通关勋章：id = course-clear:<courseId>，标题运行时生成 */
export const COURSE_MEDAL_PREFIX = 'course-clear:'

export function isCourseMedal(id: string): boolean {
  return id.startsWith(COURSE_MEDAL_PREFIX)
}

// ---------------- 每日宝箱 ----------------

export type ChestRewardType = 'points' | 'skin' | 'avatarFrame' | 'background' | 'title'

export interface ChestRewardDef {
  type: ChestRewardType
  /** points 时为点数（"5" 表示 5 积分）；其余为装扮/皮肤 id */
  id: string
  name: string
  /** 概率权重（总和 100） */
  weight: number
  rarity: Rarity
}

export const CHEST_REWARDS: ChestRewardDef[] = [
  { type: 'points', id: '5', name: '积分 +5', weight: 34, rarity: 'common' },
  { type: 'points', id: '10', name: '积分 +10', weight: 26, rarity: 'rare' },
  { type: 'points', id: '15', name: '积分 +15', weight: 14, rarity: 'rare' },
  { type: 'skin', id: 'mochi-star', name: '宠物皮肤「星星团子」', weight: 8, rarity: 'rare' },
  { type: 'avatarFrame', id: 'frame-star', name: '头像框「星辉」', weight: 6, rarity: 'rare' },
  { type: 'background', id: 'bg-aurora', name: '背景「极光掠影」', weight: 7, rarity: 'epic' },
  { type: 'title', id: 'title-chest', name: '称号「天选开箱人」', weight: 4, rarity: 'epic' },
  { type: 'points', id: '30', name: '积分 +30（大奖）', weight: 1, rarity: 'legendary' },
]

/** 宝箱产出但玩家已拥有的皮肤（不会重复发放，转为积分补偿） */
export interface ChestReward {
  type: ChestRewardType
  id: string
  name: string
  rarity: Rarity
  points?: number
}

export interface ChestRecord {
  date: string
  openedAt: number
  reward: ChestReward
}

/** 宝箱开启条件：今日已签到 + 当日有效答题 ≥ 10 道（即前两项每日任务） */
export const CHEST_REQUIRED_ANSWERS = 10

// ---------------- 知识冒险地图 ----------------

/** 关卡类型：普通 / 困难 / 最终挑战 / 错题特殊挑战 */
export type MapLevelKind = 'normal' | 'hard' | 'final' | 'wrong'

export interface MapLevelState {
  key: string
  kind: MapLevelKind
  title: string
  knowledgePoint: string
  questionIds: string[]
  correctIds: string[]
  answeredIds: string[]
  total: number
  correct: number
  answered: number
  /** 完成度 0~1（答对题数 / 总题数） */
  progress: number
  /** 通关所需答对题数 */
  requiredCorrect: number
  unlocked: boolean
  completed: boolean
  /** 解锁条件说明 */
  unlockHint: string
}

export interface CourseMapState {
  courseId: string
  levels: MapLevelState[]
  /** 待分类（其他综合）题数 */
  uncategorized: { questionIds: string[]; correctIds: string[] }
  finalCompleted: boolean
  normalCompleted: number
  normalTotal: number
}

// ---------------- 每日挑战赛 ----------------

export interface DailyChallenge {
  /** 本地日期 YYYY-MM-DD（主键） */
  date: string
  questionIds: string[]
  correctIds: string[]
  wrongIds: string[]
  combo: number
  maxCombo: number
  score: number
  /** 已作答次数（含重复作答同一题） */
  attempts: number
  /** 已领取完整挑战奖励 */
  rewardClaimed?: boolean
  startedAt?: number
  finishedAt?: number
}

export const DAILY_CHALLENGE_SIZE = 10
export const DAILY_CHALLENGE_SECONDS = 180
export const DAILY_CHALLENGE_REWARD_POINTS = 10

// ---------------- 装扮 ----------------

export type DressSlot = 'avatarFrame' | 'background' | 'title'

export interface DressItem {
  id: string
  slot: DressSlot
  name: string
  rarity: Rarity
  /** default 默认拥有 / points 积分兑换 / reward 学习或开箱解锁 */
  unlock: 'default' | 'points' | 'reward'
  price?: number
  desc: string
}

export const DRESS_ITEMS: DressItem[] = [
  { id: 'frame-default', slot: 'avatarFrame', name: '朴素相框', rarity: 'common', unlock: 'default', desc: '默认头像框' },
  { id: 'frame-star', slot: 'avatarFrame', name: '星辉边框', rarity: 'rare', unlock: 'reward', desc: '每日宝箱掉落' },
  { id: 'frame-gold', slot: 'avatarFrame', name: '鎏金边框', rarity: 'epic', unlock: 'points', price: 80, desc: '80 积分兑换' },
  { id: 'bg-default', slot: 'background', name: '素雅白', rarity: 'common', unlock: 'default', desc: '默认背景' },
  { id: 'bg-sakura', slot: 'background', name: '樱花物语', rarity: 'rare', unlock: 'points', price: 50, desc: '50 积分兑换' },
  { id: 'bg-aurora', slot: 'background', name: '极光掠影', rarity: 'epic', unlock: 'reward', desc: '每日宝箱掉落' },
  { id: 'title-default', slot: 'title', name: '萌新学者', rarity: 'common', unlock: 'default', desc: '默认称号' },
  { id: 'title-exam', slot: 'title', name: '一考就过', rarity: 'rare', unlock: 'reward', desc: '首次完成模拟考试解锁' },
  { id: 'title-course', slot: 'title', name: '课程通关王', rarity: 'epic', unlock: 'reward', desc: '完成任意一门课程的全部题目解锁' },
  { id: 'title-chest', slot: 'title', name: '天选开箱人', rarity: 'epic', unlock: 'reward', desc: '每日宝箱掉落' },
]

export const DRESS_SLOT_LABELS: Record<DressSlot, string> = {
  avatarFrame: '头像框', background: '背景', title: '称号',
}

export interface DressProfile {
  avatarFrame: string
  background: string
  title: string
  petSkin: string
  owned: string[]
  /** 个人展示勋章（最多 3 枚） */
  showcase: string[]
}

export const DEFAULT_DRESS: DressProfile = {
  avatarFrame: 'frame-default',
  background: 'bg-default',
  title: 'title-default',
  petSkin: 'classic',
  owned: [],
  showcase: [],
}

/** 个人头像可选表情 */
export const AVATAR_CHOICES = ['🎓', '🐣', '🐉', '🐦', '📚', '🧠', '🌟', '🐱', '🐰', '🦊']

// ---------------- AI 学习伙伴 ----------------

export type AiRole = 'teacher' | 'examiner' | 'classmate'

export interface AiMessage {
  role: 'user' | 'assistant'
  content: string
  at: number
}

export interface AiPartner {
  id: 'me'
  name: string
  role: AiRole
  messages: AiMessage[]
  createdAt: number
  updatedAt: number
}

export const AI_ROLE_LABELS: Record<AiRole, string> = { teacher: '老师', examiner: '考官', classmate: '同学' }

export const AI_ROLE_PROMPTS: Record<AiRole, string> = {
  teacher: '你是一位耐心的课程辅导老师，用简体中文、面向初学者，先给结论再解释原因，逻辑清楚。',
  examiner: '你是一位严格的考试考官，用简体中文，先给出判断或评分要点，再简要说明依据，并提醒易错点。',
  classmate: '你是一位一起备考的同学，用简体中文、轻松口吻交流，分享思路、互相提问，不炫耀。',
}

export const AI_SYSTEM_NOTE =
  '重要规则：你只做讲解和引导，不得声称自己的回答是平台公布的标准答案或官方答案；当你不确定或涉及具体考试标准答案时，要明确提醒用户以教材、平台公布答案为准。回复控制在 260 字以内。'

// ---------------- 年度报告 ----------------

export interface YearReport {
  year: number
  generatedAt: number
  totalAnswers: number
  totalDays: number
  bestCourse: { id: string; name: string; rate: number; answered: number } | null
  weakestPoint: { name: string; wrong: number } | null
  trend: { month: number; answers: number }[]
  medals: { id: string; title: string; at: number }[]
  level: { name: string; points: number }
  pet: { name: string; emoji: string; artSpecies?: string; customArt?: string; stage: string; exp: number } | null
  totalPoints: number
  totalCheckins: number
  streak: number
}

// ---------------- 工具 ----------------

/** 由日期+DLC 生成确定性随机种子（mulberry32） */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashSeed(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 确定性洗牌：同一个种子永远得到同一序列 */
export function seededShuffle<T>(arr: T[], seed: number): T[] {
  const a = [...arr]
  const rnd = seededRandom(seed)
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
