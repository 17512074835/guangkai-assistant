/** 全站导航树（v1.2）：五个一级页面 + 二级/三级页面定义、父级、标题、图标标识 */

export type Primary = 'home' | 'learn' | 'adventure' | 'grow' | 'me'

export interface NavLeaf {
  path: string
  title: string
  primary: Primary
  parent: string | null
  /** 图标名（lucide） */
  icon: string
  desc?: string
}

export const PRIMARY_TABS: { id: Primary; label: string; icon: string; root: string }[] = [
  { id: 'home', label: '首页', icon: 'Home', root: 'home' },
  { id: 'learn', label: '学习', icon: 'BookOpen', root: 'learn' },
  { id: 'adventure', label: '冒险', icon: 'Swords', root: 'adventure' },
  { id: 'grow', label: '成长', icon: 'TrendingUp', root: 'grow' },
  { id: 'me', label: '我的', icon: 'User', root: 'me' },
]

/** 所有可导航页面（order 即展示顺序） */
export const NAV_PAGES: NavLeaf[] = [
  // 首页
  { path: 'home', title: '首页', primary: 'home', parent: null, icon: 'Home', desc: '今日学习总览与快捷入口' },
  // 学习
  { path: 'learn', title: '学习', primary: 'learn', parent: null, icon: 'BookOpen', desc: '课程、刷题、错题、考试、复习、题库与核查' },
  { path: 'learn/courses', title: '课程中心', primary: 'learn', parent: 'learn', icon: 'Library', desc: '全部课程、课程详情、课程题库与学习进度' },
  { path: 'learn/course', title: '课程详情', primary: 'learn', parent: 'learn/courses', icon: 'BookMarked', desc: '课程题库、题目编辑、导入与薄弱分析' },
  { path: 'learn/practice', title: '题库练习', primary: 'learn', parent: 'learn', icon: 'Sparkles', desc: '随机刷题、按课程/题型刷题、专项练习' },
  { path: 'learn/wrong', title: '错题本', primary: 'learn', parent: 'learn', icon: 'BookX', desc: '按课程查看、错误次数筛选、错题重做' },
  { path: 'learn/exam', title: '模拟考试', primary: 'learn', parent: 'learn', icon: 'ListChecks', desc: '考试设置、答题、结果与历史' },
  { path: 'learn/review', title: '智能复习', primary: 'learn', parent: 'learn', icon: 'Brain', desc: '今日复习、到期复习、薄弱题目、复习计划' },
  { path: 'learn/quality', title: '题库管理', primary: 'learn', parent: 'learn', icon: 'ShieldCheck', desc: '导入、PDF、题目编辑、重复检查、质量检测' },
  { path: 'learn/review-center', title: '答案审核中心', primary: 'learn', parent: 'learn/quality', icon: 'BadgeCheck', desc: '联网搜题、AI 建议、人工确认才写入' },
  { path: 'learn/search', title: '题目搜索', primary: 'learn', parent: 'learn', icon: 'Search', desc: '按关键词/课程/题型/状态找题并直接作答' },
  // 冒险
  { path: 'adventure', title: '冒险', primary: 'adventure', parent: null, icon: 'Swords', desc: '宠物、地图、宝箱、挑战、勋章、装扮' },
  { path: 'adventure/pet', title: '宠物家园', primary: 'adventure', parent: 'adventure', icon: 'PawPrint', desc: '宠物状态、成长、喂养互动、皮肤装扮' },
  { path: 'adventure/map', title: '冒险地图', primary: 'adventure', parent: 'adventure', icon: 'Map', desc: '课程地图、知识点关卡、特殊挑战、通关记录' },
  { path: 'adventure/map/course', title: '课程地图', primary: 'adventure', parent: 'adventure/map', icon: 'Map', desc: '该课程的知识点关卡' },
  { path: 'adventure/challenge', title: '每日挑战', primary: 'adventure', parent: 'adventure', icon: 'Zap', desc: '每日随机题、限时挑战、连击、最高成绩' },
  { path: 'adventure/medals', title: '勋章收藏册', primary: 'adventure', parent: 'adventure', icon: 'Trophy', desc: '已获得、未解锁、隐藏成就' },
  { path: 'adventure/dress', title: '个人装扮', primary: 'adventure', parent: 'adventure', icon: 'Shirt', desc: '头像、头像框、背景、称号、宠物装饰' },
  { path: 'adventure/ai', title: 'AI 学习伙伴', primary: 'adventure', parent: 'adventure', icon: 'Heart', desc: '讲解错题、简答训练、模拟提问' },
  // 成长
  { path: 'grow', title: '成长', primary: 'grow', parent: null, icon: 'TrendingUp', desc: '学习数据、薄弱点、复习计划、报告、成就' },
  { path: 'grow/overview', title: '学习总览', primary: 'grow', parent: 'grow', icon: 'BarChart3', desc: '累计答题、正确率、学习天数、连续打卡、时长' },
  { path: 'grow/weak', title: '薄弱知识点', primary: 'grow', parent: 'grow', icon: 'Target', desc: '按课程查看错误较多的知识点并专项训练' },
  { path: 'grow/review-plan', title: '智能复习计划', primary: 'grow', parent: 'grow', icon: 'CalendarClock', desc: '今日复习、未来复习安排、复习完成记录' },
  { path: 'grow/reports', title: '学习报告', primary: 'grow', parent: 'grow', icon: 'FileBarChart', desc: '每日、每周、月度、年度学习报告' },
  { path: 'grow/achievements', title: '学习成就', primary: 'grow', parent: 'grow', icon: 'Medal', desc: '等级、积分、勋章、成长记录' },
  // 我的
  { path: 'me', title: '我的', primary: 'me', parent: null, icon: 'User', desc: '个人资料、账号、云端同步与设置' },
  { path: 'me/profile', title: '个人资料', primary: 'me', parent: 'me', icon: 'IdCard', desc: '头像、昵称、简介、账号信息' },
  { path: 'me/customize', title: '头像与背景', primary: 'me', parent: 'me', icon: 'ImagePlus', desc: '自定义头像（上传/裁剪/缩放）与背景（内置素材/图片/渐变/纯色）' },
  { path: 'me/account', title: '账号与安全', primary: 'me', parent: 'me', icon: 'ShieldCheck', desc: '登录、注册、退出、改密、邮箱验证、重置密码' },
  { path: 'me/sync', title: '云端同步', primary: 'me', parent: 'me', icon: 'Cloud', desc: '同步状态、数据对比、手动同步、冲突处理' },
  { path: 'me/learning', title: '我的学习', primary: 'me', parent: 'me', icon: 'GraduationCap', desc: '积分等级、收藏、消息、最近访问、学习历史' },
  { path: 'me/rewards', title: '积分与等级', primary: 'me', parent: 'me/learning', icon: 'Coins', desc: '积分余额、明细、等级、成就勋章、签到日历' },
  { path: 'me/favorites', title: '我的收藏', primary: 'me', parent: 'me/learning', icon: 'Star', desc: '收藏的功能、题目、知识点' },
  { path: 'me/messages', title: '消息中心', primary: 'me', parent: 'me/learning', icon: 'Bell', desc: '复习提醒、任务奖励、积分、升级、勋章、审核与同步' },
  { path: 'me/recents', title: '最近访问', primary: 'me', parent: 'me/learning', icon: 'History', desc: '最近打开的页面，可一键继续' },
  { path: 'me/history', title: '学习历史', primary: 'me', parent: 'me/learning', icon: 'Clock', desc: '最近刷题轮次与答题记录' },
  { path: 'me/appearance', title: '外观与个性化', primary: 'me', parent: 'me', icon: 'Palette', desc: '主题、字号、动画、音效、宠物互动、首页布局、常用功能' },
  { path: 'me/data', title: '数据管理', primary: 'me', parent: 'me', icon: 'Database', desc: '导出、导入、完整性检查、缓存清理、AI 与搜索设置' },
  { path: 'me/about', title: '关于', primary: 'me', parent: 'me', icon: 'Info', desc: '版本信息、更新记录、意见反馈入口' },
  // 全局
  { path: 'search', title: '全局搜索', primary: 'home', parent: 'home', icon: 'Search', desc: '搜索课程、题目、错题、知识点、功能与收藏' },
  { path: 'welcome', title: '欢迎', primary: 'home', parent: null, icon: 'Sparkles', desc: '登录、注册或本地模式' },
  { path: 'login', title: '登录', primary: 'me', parent: 'welcome', icon: 'LogIn', desc: '邮箱登录' },
  { path: 'signup', title: '注册', primary: 'me', parent: 'welcome', icon: 'UserPlus', desc: '邮箱注册' },
]

const LEAF_MAP = new Map(NAV_PAGES.map((n) => [n.path, n]))

/** 把具体路径归一化到导航树上的 key（去掉参数） */
export function navKey(path: string): string {
  const p = path.replace(/^#?\/?/, '').replace(/\/+$/, '')
  if (!p) return 'home'
  const parts = p.split('/')
  if (parts[0] === 'learn' && parts[1] === 'course') return 'learn/course'
  if (parts[0] === 'adventure' && parts[1] === 'map' && parts[2]) return 'adventure/map/course'
  if (parts[0] === 'grow' && parts[1] === 'weak' && parts[2]) return 'grow/weak'
  return p
}

export function leafOf(path: string): NavLeaf {
  return LEAF_MAP.get(navKey(path)) ?? LEAF_MAP.get('home')!
}

export function titleOf(path: string): string {
  return leafOf(path).title
}

export function primaryOf(path: string): Primary {
  return leafOf(path).primary
}

/** 父级路径（返回用）；参数化页面返回它不带参数的上级 */
export function parentOf(path: string): string | null {
  const key = navKey(path)
  if (key === 'learn/course') return 'learn/courses'
  if (key === 'adventure/map/course') return 'adventure/map'
  if (key === 'grow/weak') return 'grow'
  const leaf = LEAF_MAP.get(key)
  return leaf?.parent ?? null
}

/** 面包屑（首页 → … → 当前） */
export function breadcrumbOf(path: string): { path: string; title: string }[] {
  const out: { path: string; title: string }[] = []
  let cur: string | null = path
  const seen = new Set<string>()
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    out.unshift({ path: cur, title: titleOf(cur) })
    cur = parentOf(cur)
  }
  return out
}

/** 默认路由（打开应用直接进首页） */
export const DEFAULT_ROUTE = 'home'

/** 首页常用功能可选项 */
export const QUICK_ACTIONS: { id: string; label: string; path: string; icon: string; desc: string }[] = [
  { id: 'practice', label: '开始刷题', path: 'learn/practice', icon: 'Sparkles', desc: '随机抽题 · 即时判分' },
  { id: 'courses', label: '课程中心', path: 'learn/courses', icon: 'Library', desc: '全部课程与题库' },
  { id: 'wrong', label: '错题本', path: 'learn/wrong', icon: 'BookX', desc: '错题复习与重做' },
  { id: 'exam', label: '模拟考试', path: 'learn/exam', icon: 'ListChecks', desc: '限时模拟考试' },
  { id: 'review', label: '智能复习', path: 'grow/review-plan', icon: 'CalendarClock', desc: '今日到期复习计划' },
  { id: 'weak', label: '薄弱知识点', path: 'grow/weak', icon: 'Target', desc: '按知识点查漏补缺' },
  { id: 'search', label: '题目搜索', path: 'learn/search', icon: 'Search', desc: '全局找题' },
  { id: 'quality', label: '题库管理', path: 'learn/quality', icon: 'ShieldCheck', desc: '质检 · 编辑 · 纠错' },
  { id: 'adventure', label: '冒险乐园', path: 'adventure', icon: 'Swords', desc: '宠物 · 宝箱 · 挑战' },
  { id: 'stats', label: '学习数据', path: 'grow/overview', icon: 'BarChart3', desc: '学习总览与趋势' },
  { id: 'messages', label: '消息中心', path: 'me/messages', icon: 'Bell', desc: '提醒与通知' },
  { id: 'rewards', label: '积分与等级', path: 'me/rewards', icon: 'Coins', desc: '积分明细与勋章' },
]
