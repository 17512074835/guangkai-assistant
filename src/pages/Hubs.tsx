/** 五个一级页面中的三个中心页（v1.2）：学习 / 冒险 / 成长 */
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Library, Sparkles, BookX, ListChecks, Brain, ShieldCheck, BadgeCheck, Search, ChevronRight,
  PawPrint, Map, MapPin, Gift, Zap, Trophy, Shirt, Heart, TrendingUp, BarChart3, Target, CalendarClock, FileBarChart, Medal, Star,
} from 'lucide-react'
import { db } from '../db'
import { navigate, back } from '../lib/router'
import { PetFigure } from '../components/PetArt'
import { useUIState } from '../lib/router'

function HubItem({ icon, title, desc, onClick, badge }: { icon: React.ReactNode; title: string; desc: string; onClick: () => void; badge?: string }) {
  return (
    <button className="hub-item" onClick={onClick}>
      <span className="hub-icon">{icon}</span>
      <span className="hub-text"><b>{title}</b><small>{desc}</small></span>
      {badge && <span className="chip blue">{badge}</span>}
      <ChevronRight size={17} className="hub-chev" />
    </button>
  )
}

export function LearnHub() {
  const [fav, setFav] = useUIState<Record<string, boolean>>('learn-fav', {})
  const coursCount = useLiveQuery(() => db.courses.count(), [], 0)
  const qCount = useLiveQuery(() => db.questions.count(), [], 0)
  const wrongOpen = useLiveQuery(() => db.wrongQuestions.filter((w) => !w.mastered).count(), [], 0)
  const sections: { key: string; title: string; icon: React.ReactNode; items: { icon: React.ReactNode; title: string; desc: string; path: string; params?: Record<string, string>; badge?: string }[] }[] = [
    {
      key: 'courses', title: '课程中心', icon: <Library size={16} />, items: [
        { icon: <Library size={17} />, title: '全部课程', desc: `${coursCount} 门课程 · 共 ${qCount} 题`, path: 'learn/courses' },
        { icon: <Sparkles size={17} />, title: '课程题库', desc: '在课程详情里查看、编辑、导入题目', path: 'learn/courses' },
      ],
    },
    {
      key: 'practice', title: '题库练习', icon: <Sparkles size={16} />, items: [
        { icon: <Sparkles size={17} />, title: '按科目刷题', desc: '选一门科目按顺序刷 · 每轮最多 50 题 · 即时判分', path: 'learn/practice' },
        { icon: <Search size={17} />, title: '按知识点 / 专项练习', desc: '在薄弱知识点里按知识点抽题', path: 'grow/weak' },
      ],
    },
    {
      key: 'wrong', title: '错题本', icon: <BookX size={16} />, items: [
        { icon: <BookX size={17} />, title: '全部错题', desc: `${wrongOpen} 题未掌握，支持按课程、错误次数、已掌握筛选与重做`, path: 'learn/wrong', badge: wrongOpen ? `${wrongOpen}` : undefined },
      ],
    },
    {
      key: 'exam', title: '模拟考试', icon: <ListChecks size={16} />, items: [
        { icon: <ListChecks size={17} />, title: '模拟考试', desc: '考试设置 · 限时答题 · 交卷统一判分 · 历史记录', path: 'learn/exam' },
      ],
    },
    {
      key: 'review', title: '智能复习', icon: <Brain size={16} />, items: [
        { icon: <CalendarClock size={17} />, title: '今日复习与计划', desc: '今日复习、到期复习、复习完成记录', path: 'grow/review-plan' },
        { icon: <Target size={17} />, title: '薄弱题目', desc: '按知识点汇总错误题目并专项训练', path: 'grow/weak' },
      ],
    },
    {
      key: 'quality', title: '题库管理', icon: <ShieldCheck size={16} />, items: [
        { icon: <ShieldCheck size={17} />, title: '题库质量管理', desc: '全量质检 · 异常题目 · 编辑留痕与恢复 · 重复题检查 · 用户反馈', path: 'learn/quality' },
        { icon: <BadgeCheck size={17} />, title: '答案审核中心', desc: '联网搜题 + AI 建议，人工确认后才写入题库', path: 'learn/quality/review' },
        { icon: <Library size={17} />, title: '题库导入（PDF / 网页抓题）', desc: '进入课程详情 → 导入 PDF 题库 / 网页抓题', path: 'learn/courses' },
      ],
    },
  ]
  const filtered = sections.filter((s) => !fav[s.key])
  return (
    <div className="page hub-page">
      <div className="page-header"><div><h1>学习</h1><p className="subtitle">课程、刷题、错题、考试、复习、题库与答案核查的统一入口</p></div></div>
      {filtered.length === 0 && <div className="card muted center" style={{ padding: 18 }}>全部分类都已隐藏；可在「我的 → 外观与个性化 → 常用功能设置」里恢复。</div>}
      {filtered.map((s) => (
        <section key={s.key} className="hub-section">
          <div className="hub-section-title">{s.icon} {s.title}</div>
          <div className="hub-list">
            {s.items.map((it) => (
              <HubItem key={it.title + it.path} icon={it.icon} title={it.title} desc={it.desc} badge={it.badge} onClick={() => navigate(it.path, it.params ?? {})} />
            ))}
          </div>
        </section>
      ))}
      <p className="permission-hint" style={{ marginTop: 14 }}>小提示：答案联网搜索只提供建议，任何搜索或 AI 建议都必须由你在答案审核中心点击确认才会写入正式题库。</p>
      <div className="hub-footer">
        <button className="link-btn" onClick={() => navigate('search')}><Search size={13} /> 全局搜索</button>
        <button className="link-btn" onClick={() => navigate('me/appearance')}>编辑分类显示</button>
        <button className="link-btn" onClick={() => setFav({})}>显示全部分类</button>
      </div>
    </div>
  )
}

export function AdventureHub() {
  const pet = useLiveQuery(async () => (await import('../db/adventure')).getPetView(), [], null as any)
  const chest = useLiveQuery(async () => (await import('../db/adventure')).getChestStatus(), [], null as any)
  const challenge = useLiveQuery(async () => (await import('../db/adventure')).getChallengeStatus(), [], null as any)
  const medals = useLiveQuery(async () => (await import('../db/adventure')).getMedalBook(), [], null as any)
  const courses = useLiveQuery(() => db.courses.orderBy('name').toArray(), [], [])
  return (
    <div className="page hub-page adv-hub">
      <div className="page-header"><div><h1>冒险</h1><p className="subtitle">宠物 · 地图 · 宝箱 · 挑战 · 勋章 · 装扮</p></div></div>
      {pet && (
        <button className="adv-hub-pet" onClick={() => navigate('adventure/pet')}>
          <span className="adv-hub-emoji"><PetFigure artSpecies={pet.artSpecies} species={pet.pet.species} stage={pet.stage.stage} skin={pet.pet.skin} customArt={pet.customArt} size={62} /></span>
          <span className="grow">
            <b>{pet.pet.name} <i className="chip orange">{pet.stage.name}</i></b>
            <small>{pet.moodText} · 经验 {pet.pet.exp}{pet.stage.next ? `/${pet.stage.next.minExp}` : ''}</small>
          </span>
          <ChevronRight size={18} />
        </button>
      )}
      <div className="hub-section">
        <div className="hub-section-title"><PawPrint size={16} /> 宠物家园</div>
        <div className="hub-list">
          <HubItem icon={<PawPrint size={17} />} title="宠物状态与成长" desc="查看阶段、经验、心情；摸摸头 / 喂食 / 玩耍 / 一起学习" onClick={() => navigate('adventure/pet')} />
          <HubItem icon={<Shirt size={17} />} title="宠物装扮" desc="皮肤与外观（开宝箱 / 学习解锁）" onClick={() => navigate('adventure/dress')} />
        </div>
      </div>
      <div className="hub-section">
        <div className="hub-section-title"><Map size={16} /> 冒险地图</div>
        <div className="hub-list">
          <HubItem icon={<Map size={17} />} title="课程地图" desc="每门课程独立：知识点关卡 · 困难关 · 最终挑战 · 错题挑战" onClick={() => navigate('adventure/map')} badge={`${courses.length} 门`} />
          <HubItem icon={<MapPin size={17} />} title="知识点关卡" desc="答对 60% 解锁下一关；进度只来自真实答题记录" onClick={() => navigate('adventure/map')} />
          <HubItem icon={<Trophy size={17} />} title="课程通关记录" desc="全部普通关卡 + 最终挑战完成后获得专属通关勋章" onClick={() => navigate('adventure/medals')} />
        </div>
      </div>
      <div className="hub-section">
        <div className="hub-section-title"><Gift size={16} /> 每日宝箱</div>
        <div className="hub-list">
          <HubItem icon={<Gift size={17} />} title={chest?.claimed ? '今日已开箱' : chest?.available ? '宝箱可以开了！' : '每日任务奖励'} desc={chest?.claimed ? `明天再来 · 今日奖励：${chest.record?.reward.name ?? ''}` : `今日有效答题 ${chest?.progressAnswers ?? 0}/${chest?.requiredAnswers ?? 10}${chest?.reasons?.length ? ' · ' + chest.reasons.join('，') : ''}`} onClick={() => navigate('adventure/chest')} badge={chest?.available ? '可开' : undefined} />
        </div>
      </div>
      <div className="hub-section">
        <div className="hub-section-title"><Zap size={16} /> 每日挑战</div>
        <div className="hub-list">
          <HubItem icon={<Zap size={17} />} title="每日限时挑战" desc={challenge?.claimed ? '今日已完成并领奖，可继续练习' : `10 题 · 3 分钟 · 连击加分 · 最高分 ${challenge?.bestScore ?? 0}`} onClick={() => navigate('adventure/challenge')} badge={challenge?.finished ? '已完成' : undefined} />
        </div>
      </div>
      <div className="hub-section">
        <div className="hub-section-title"><Trophy size={16} /> 勋章与装扮</div>
        <div className="hub-list">
          <HubItem icon={<Trophy size={17} />} title="勋章收藏册" desc={`已获得 ${medals?.unlockedCount ?? 0}/${medals?.defs?.length ?? 0} 枚 · 普通/稀有/史诗/传说 · 隐藏成就`} onClick={() => navigate('adventure/medals')} />
          <HubItem icon={<Shirt size={17} />} title="个人装扮" desc="头像 · 头像框 · 背景 · 称号 · 宠物皮肤（积分兑换与学习解锁）" onClick={() => navigate('adventure/dress')} />
          <HubItem icon={<Heart size={17} />} title="AI 学习伙伴" desc="错题讲解 · 简答训练 · 模拟考试提问" onClick={() => navigate('adventure/ai')} />
        </div>
      </div>
    </div>
  )
}

export function GrowHub() {
  const stats = useLiveQuery(async () => {
    const { loadStats } = await import('../lib/insights')
    return loadStats()
  }, [], null as any)
  const groups: { title: string; icon: React.ReactNode; items: { icon: React.ReactNode; title: string; desc: string; path: string }[] }[] = [
    {
      title: '学习总览', icon: <BarChart3 size={16} />, items: [
        { icon: <BarChart3 size={17} />, title: '学习总览', desc: '累计答题、正确率、学习天数、连续打卡、近 7/30 天趋势、积分曲线、宠物成长', path: 'grow/overview' },
      ],
    },
    {
      title: '课程掌握情况', icon: <LibraryIcon />, items: [
        { icon: <TrendingUp size={17} />, title: '各课程掌握程度', desc: '每门课的掌握度、未掌握错题、正确率', path: 'grow/overview' },
      ],
    },
    {
      title: '薄弱知识点', icon: <Target size={16} />, items: [
        { icon: <Target size={17} />, title: '薄弱知识点', desc: '错误较多的知识点、长期未掌握的题目、薄弱专项训练', path: 'grow/weak' },
      ],
    },
    {
      title: '智能复习计划', icon: <CalendarClock size={16} />, items: [
        { icon: <CalendarClock size={17} />, title: '今日与未来复习安排', desc: '今日待复习、到期复习、复习完成记录、复习计划', path: 'grow/review-plan' },
      ],
    },
    {
      title: '学习报告', icon: <FileBarChart size={16} />, items: [
        { icon: <FileBarChart size={17} />, title: '学习报告', desc: '每日 / 每周 / 月度报告 + 年度学习报告（可生成分享图片）', path: 'grow/reports' },
      ],
    },
    {
      title: '学习成就', icon: <Medal size={16} />, items: [
        { icon: <Medal size={17} />, title: '等级 · 积分 · 勋章 · 成长记录', desc: '积分余额与明细、等级进度、勋章收藏、宠物成长', path: 'grow/achievements' },
      ],
    },
  ]
  return (
    <div className="page hub-page">
      <div className="page-header"><div><h1>成长</h1><p className="subtitle">学习数据和个人成长中心（全部来自真实学习记录）</p></div></div>
      {stats && (
        <div className="hub-stats">
          <div><b>{stats.totalAnswers}</b><span>累计答题</span></div>
          <div><b>{stats.totalDays}</b><span>学习天数</span></div>
          <div><b>{stats.streak}</b><span>连续打卡</span></div>
          <div><b>{stats.reviewToday.rate === null ? '—' : stats.reviewToday.rate + '%'}</b><span>今日复习完成</span></div>
        </div>
      )}
      {groups.map((g) => (
        <section key={g.title} className="hub-section">
          <div className="hub-section-title">{g.icon} {g.title}</div>
          <div className="hub-list">
            {g.items.map((it) => <HubItem key={it.title} icon={it.icon} title={it.title} desc={it.desc} onClick={() => navigate(it.path)} />)}
          </div>
        </section>
      ))}
      <p className="permission-hint" style={{ marginTop: 12 }}>所有统计由本地答题、错题、签到与积分记录实时计算；数据不足时显示「—」或 0，不做估算。</p>
    </div>
  )
}

function LibraryIcon() {
  return <Star size={16} />
}

/** 冒险地图选课页（未带 courseId 时） */
export function AdventureMapPicker() {
  const courses = useLiveQuery(() => db.courses.orderBy('name').toArray(), [], [])
  return (
    <div className="page">
      <div className="sub-top"><button className="back-btn" onClick={() => back()}>‹ 返回</button><div className="grow"><h1>冒险地图</h1><p className="subtitle">选一门课程进入它的知识点关卡地图</p></div></div>
      <div className="list">
        {(courses ?? []).map((c) => (
          <button key={c.id} className="list-row" onClick={() => navigate('adventure/map', { courseId: c.id })}>
            <span className="icon-badge purple"><Map size={16} /></span>
            <div className="grow"><div className="title">{c.name}</div><div className="sub">进入地图 · 普通关卡 / 困难关 / 最终挑战 / 错题挑战</div></div>
            <ChevronRight size={17} className="chevron" />
          </button>
        ))}
        {(courses ?? []).length === 0 && <div className="muted center" style={{ padding: 16 }}>还没有课程</div>}
      </div>
    </div>
  )
}
