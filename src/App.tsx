/** v1.2 应用主体：hash 路由栈、五一级页面、状态记忆、欢迎页、全局搜索、动态页面标题 */
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Home, BookOpen, Swords, TrendingUp, User as UserIcon, Search, ChevronLeft, ChevronRight } from 'lucide-react'
import { db, importBackup } from './db'
import { HomePage } from './pages/HomePage'
import { CoursesPage } from './pages/CoursesPage'
import { CourseDetailPage } from './pages/CourseDetailPage'
import { AnswerPage } from './pages/AnswerPage'
import { WrongBookPage } from './pages/WrongBookPage'
import { MePage } from './pages/MePage'
import { ExamPage } from './pages/ExamPage'
import { WeakAnalysisPage } from './pages/WeakAnalysisPage'
import { RewardsPage } from './components/Rewards'
import { ChallengePage } from './pages/AdventurePages'
import { ChestPage } from './pages/ChestPage'
import { PetPage } from './pages/PetHomePage'
import { AdventureMapPage, MedalsPage, DressPage, AiPartnerPage, YearReportPage } from './pages/AdventureMorePages'
import { lazy, Suspense } from 'react'
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const StatsPage = lazy(() => import('./pages/StatsPage').then((m) => ({ default: m.StatsPage })))
const SearchPage = lazy(() => import('./pages/SearchPage').then((m) => ({ default: m.SearchPage })))
const QualityPages = lazy(() => import('./pages/QualityPages').then((m) => ({ default: m.QualityPages })))
const ReviewCenterPage = lazy(() => import('./pages/ReviewCenterPage').then((m) => ({ default: m.ReviewCenterPage })))
const WelcomePage = lazy(() => import('./pages/WelcomePage').then((m) => ({ default: m.WelcomePage })))
const GlobalSearchPage = lazy(() => import('./pages/GlobalSearchPage').then((m) => ({ default: m.GlobalSearchPage })))
const MeCenterL = lazy(() => import('./pages/MeCenter').then((m) => ({ default: m.MeCenter })))
const CustomizePageL = lazy(() => import('./pages/CustomizePage').then((m) => ({ default: m.CustomizePage })))
const LazyMe = { Changelog: lazy(() => import('./pages/MeSubPages').then((m) => ({ default: m.ChangelogPage }))), Profile: lazy(() => import('./pages/MeSubPages').then((m) => ({ default: m.ProfilePage }))), Account: lazy(() => import('./pages/MeSubPages').then((m) => ({ default: m.AccountPage }))), Sync: lazy(() => import('./pages/MeSubPages').then((m) => ({ default: m.SyncPage }))), Learning: lazy(() => import('./pages/MeSubPages').then((m) => ({ default: m.LearningCenter }))), Favorites: lazy(() => import('./pages/MeSubPages').then((m) => ({ default: m.FavoritesPage }))), Messages: lazy(() => import('./pages/MeSubPages').then((m) => ({ default: m.MessagesPage }))), Recents: lazy(() => import('./pages/MeSubPages').then((m) => ({ default: m.RecentsPage }))), History: lazy(() => import('./pages/MeSubPages').then((m) => ({ default: m.LearningHistoryPage }))), About: lazy(() => import('./pages/MeSubPages').then((m) => ({ default: m.AboutPage }))) }
const LazyGrow = { ReviewPlan: lazy(() => import('./pages/GrowSubPages').then((m) => ({ default: m.ReviewPlanPage }))), Reports: lazy(() => import('./pages/GrowSubPages').then((m) => ({ default: m.ReportsPage }))), WeakPicker: lazy(() => import('./pages/GrowSubPages').then((m) => ({ default: m.WeakPicker }))), Achievements: lazy(() => import('./pages/GrowSubPages').then((m) => ({ default: m.AchievementsPage }))) }
const LazyHubs = { Learn: lazy(() => import('./pages/Hubs').then((m) => ({ default: m.LearnHub }))), Adventure: lazy(() => import('./pages/Hubs').then((m) => ({ default: m.AdventureHub }))), Grow: lazy(() => import('./pages/Hubs').then((m) => ({ default: m.GrowHub }))), MapPicker: lazy(() => import('./pages/Hubs').then((m) => ({ default: m.AdventureMapPicker }))) }
import { APP_VERSION } from './version'
import { loadPrefs, savePrefs, normalizePrefs, applyPrefs, resolveDark, systemDark, type Prefs } from './lib/prefs'
import { useRoute, navigate, back, switchPrimary, startRouter, useScrollRestore, type RouteState, getUIState } from './lib/router'
import { recordVisit, getProfile, saveProfile } from './db/appdata'
import { syncNativeStatusBar } from './lib/nativeApp'
import { cloudConfigured } from './lib/cloud'
import { resolvePageBackground, applyPageBackground, type PageKey } from './lib/pageBackgrounds'
import { titleOf, primaryOf, PRIMARY_TABS, QUICK_ACTIONS } from './lib/nav'

/** 兼容旧 go(tab, arg) 签名：映射到新路由 */
function go(t: string, arg?: any): void {
  switch (t) {
    case 'home': navigate('home'); return
    case 'courses': navigate(arg ? 'learn/course' : 'learn/courses', arg ? { courseId: String(arg) } : {}); return
    case 'answer': navigate('learn/practice', arg ? { courseId: String(arg) } : {}); return
    case 'wrong': navigate('learn/wrong'); return
    case 'exam': navigate('learn/exam', arg ? { courseId: String(arg) } : {}); return
    case 'weak': navigate('grow/weak', arg ? { courseId: String(arg) } : {}); return
    case 'rewards': navigate('me/rewards'); return
    case 'settings': navigate('me/appearance'); return
    case 'stats': navigate('grow/overview'); return
    case 'search': navigate('search'); return
    case 'quality': {
      const sub = arg && typeof arg === 'object' ? arg.sub : null
      if (sub === 'review') navigate('learn/quality/review'); 
      else if (sub === 'issues') navigate('learn/quality/issues', { filter: arg.filter ?? '', courseId: arg.courseId ?? '', questionId: arg.questionId ?? '' });
      else if (sub === 'feedback') navigate('learn/quality/feedback');
      else navigate('learn/quality');
      return
    }
    case 'review': navigate('learn/review-center', typeof arg === 'string' ? { questionId: arg } : {}); return
    case 'adventure': {
      if (typeof arg === 'string' && arg && arg !== 'home') navigate('adventure/' + (arg === 'map' ? 'map' : arg === 'medals' ? 'medals' : arg === 'dress' ? 'dress' : arg === 'ai' ? 'ai' : arg === 'challenge' ? 'challenge' : arg === 'report' ? 'report' : arg === 'pet' ? 'pet' : 'home'))
      else if (arg && typeof arg === 'object') {
        const sub = arg.sub ?? 'home'; const cid = arg.courseId
        if (sub === 'map' && cid) navigate('adventure/map', { courseId: String(cid) }); else if (sub === 'home') navigate('adventure'); else navigate('adventure/' + sub, cid ? { courseId: String(cid) } : {})
      } else navigate('adventure')
      return
    }
    case 'me': navigate(arg === 'rewards' ? 'me/rewards' : 'me'); return
    default: navigate('home')
  }
}

export type Tab = string

export default function App() {
  const { route, path, params, dir } = useRoute()
  const [toast, setToast] = useState<string | null>(null)
  const notify = (msg: string) => setToast(msg)
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs())
  const [sysDark, setSysDark] = useState<boolean>(() => systemDark())
  const dark = resolveDark(prefs, sysDark)
  const [profileReady, setProfileReady] = useState(false)
  const [profileMode, setProfileMode] = useState<'none' | 'local' | 'account'>('none')

  useEffect(() => {
    startRouter()
    void (async () => { const p = await getProfile(); setProfileMode(p.mode); setProfileReady(true) })()
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (mq) {
      const onChange = () => setSysDark(mq.matches)
      mq.addEventListener?.('change', onChange)
      return () => mq.removeEventListener?.('change', onChange)
    }
  }, [])
  useEffect(() => { applyPrefs(prefs, sysDark); savePrefs(prefs); void syncNativeStatusBar(dark) }, [prefs, sysDark, dark])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2600); return () => clearTimeout(t) }, [toast])
  // v1.4.0：五个一级页面背景（首页/学习/冒险/成长/我的）
  useEffect(() => {
    let cancelled = false
    const apply = async () => {
      try {
        const p = await getProfile()
        if (cancelled) return
        applyPageBackground(resolvePageBackground(p.pageBackgrounds, primaryOf(path) as PageKey))
      } catch { /* ignore */ }
    }
    void apply()
    const onSaved = () => { void apply() }
    window.addEventListener('gk-profile-saved', onSaved)
    return () => { cancelled = true; window.removeEventListener('gk-profile-saved', onSaved) }
  }, [path, profileReady])

  // v1.4.1：云端自动同步（仅在已配置云端且登录云端账号时生效；3 分钟节流）——
  // 定时 60s 轮询 + 回到前台 + 网络恢复 各尝试一次；隐藏/未登录/未配置时直接跳过
  useEffect(() => {
    let stopped = false
    const tick = async (from: 'timer' | 'visible' | 'online') => {
      if (stopped) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      try {
        const { maybeAutoSync } = await import('./lib/sync')
        const r = await maybeAutoSync()
        if (r.ran && r.ok === false) notify(`自动同步未成功：${r.message ?? ''}`)
        void from
      } catch { /* ignore */ }
    }
    const t = window.setInterval(() => { void tick('timer') }, 60 * 1000)
    const onVisible = () => { if (document.visibilityState === 'visible') void tick('visible') }
    const onOnline = () => { void tick('online') }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    return () => { stopped = true; window.clearInterval(t); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('online', onOnline) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // 滚动位置记忆
  useScrollRestore()

  // 记录最近访问 + 页面标题
  useEffect(() => {
    void recordVisit({ path, title: titleOf(path), params }).then(() => { try { window.dispatchEvent(new CustomEvent('gk-visited')) } catch { /* ignore */ } }).catch(() => {})
    try { document.title = `${titleOf(path)} · 广开智能答题助手` } catch { /* ignore */ }
  }, [route.key]) // eslint-disable-line react-hooks/exhaustive-deps

  // 升级后首次启动：全量质检一次（只写质量状态）
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        if (localStorage.getItem('gk-quality-audit-v1')) return
        for (let i = 0; i < 40 && !cancelled; i++) {
          const n = await db.questions.count()
          if (n > 0) {
            const { runQualityAudit } = await import('./db/quality')
            if (cancelled) return
            await runQualityAudit()
            if (cancelled) return
            localStorage.setItem('gk-quality-audit-v1', '1')
            window.dispatchEvent(new CustomEvent('gk-quality-audited'))
            return
          }
          await new Promise((r) => setTimeout(r, 500))
        }
      } catch { /* ignore */ }
    }
    void run()
    return () => { cancelled = true }
  }, [])

  // 首次打开自动载入内置题库（v1.2.4：失败不再静默；不写标记，下次启动/联网后重试）
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        if (localStorage.getItem('gk-builtin-autoloaded')) return
        const count = await db.courses.count()
        if (count > 0) { localStorage.setItem('gk-builtin-autoloaded', '1'); return }
        notify('正在载入内置题库…')
        const res = await fetch(`${import.meta.env.BASE_URL}builtin-backup.json`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const parsed = await res.json()
        if (cancelled) return
        const r = await importBackup(parsed)
        localStorage.setItem('gk-builtin-autoloaded', '1')
        notify(`已载入内置题库：${r.addedCourses} 门课 · ${r.addedQuestions} 题`)
      } catch (e) {
        if (cancelled) return
        notify(`内置题库载入失败（${e instanceof Error ? e.message : '未知错误'}）：可到「我的 → 一键载入内置题库」重试`)
      }
    }
    void run()
    return () => { cancelled = true }
  }, [])

  // 内置题库增量同步（v1.2.3）：老用户补齐新增课程/新题，并修复选项损坏的旧题；不覆盖正常题与学习记录
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const { syncBuiltinBank } = await import('./db/builtin')
        const r = await syncBuiltinBank()
        if (!cancelled && (r.addedCourses || r.addedQuestions || r.repaired)) {
          notify(`内置题库已更新：新增 ${r.addedQuestions} 题${r.addedCourses ? `（${r.addedCourses} 门课）` : ''}${r.repaired ? `，修复 ${r.repaired} 题` : ''}`)
        }
      } catch { /* 补题失败不影响使用，下次启动重试 */ }
    })()
    return () => { cancelled = true }
  }, [])

  const courseCount = useLiveQuery(() => db.courses.count(), [], 0)

  // v1.6.0：三门重点课程（客户服务管理 / 财务管理 / 人力资源）首次启动自动标星（只做一次；等内置题库载入后再做）
  useEffect(() => {
    if (!courseCount || localStorage.getItem('gk-star-seed-v160')) return
    let cancelled = false
    void (async () => {
      try {
        const n = await (await import('./db')).seedDefaultStarredCourses()
        if (n > 0) localStorage.setItem('gk-star-seed-v160', '1')
        if (!cancelled && n > 0) notify(`已把 ${n} 门重点课程（客户服务管理 / 财务管理 / 人力资源）标星置顶`)
      } catch { /* 标星失败不影响使用 */ }
    })()
    return () => { cancelled = true }
  }, [courseCount])

  // v1.4.1：处理邮件确认/魔法链接回跳（Supabase 把 #access_token=...&refresh_token=... 放在 hash 里）
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const h = window.location.hash || ''
        // v1.4.4：邮件链接失效（过期/用过）时 Supabase 会回跳 #error=access_denied&error_code=otp_expired…：提示用户重发，而不是默默当成首页
        const { authErrorHashMessage } = await import('./lib/router')
        const errMsg = authErrorHashMessage(h)
        if (errMsg) {
          notify(errMsg)
          try { sessionStorage.setItem('gk-auth-error', errMsg) } catch { /* ignore */ }
          try { window.history.replaceState(null, '', window.location.pathname + window.location.search + '#/me/account') } catch { /* ignore */ }
          navigate('me/account')
          return
        }
        if (!/[#&](access_token|refresh_token)=/.test(h)) return
        const p = new URLSearchParams(h.replace(/^#\/?/, ''))
        const access = p.get('access_token'); const refresh = p.get('refresh_token')
        const typ = p.get('type') || ''
        if (!access) return
        // 先把 hash 清干净（避免把 token 留在地址栏/历史里），再建立登录态
        try { window.history.replaceState(null, '', window.location.pathname + window.location.search + '#/me/account') } catch { /* ignore */ }
        if (!cloudConfigured()) return
        const { adoptCloudSession } = await import('./lib/auth')
        const acc = adoptCloudSession({ accessToken: access, refreshToken: refresh, expiresIn: Number(p.get('expires_in')) || null, email: p.get('email') ?? undefined })
        if (cancelled || !acc) return
        notify(typ === 'recovery' ? '已通过邮件链接登录，请到「账号与安全」修改密码' : '邮箱验证成功，已登录云端账号')
        const prof = await getProfile(); await saveProfile({ mode: 'account', nickname: acc.nickname || prof.nickname, avatar: prof.avatar || '🎓' })
        setProfileMode('account')
        navigate('me/account')
      } catch { /* ignore */ }
    }
    void run()
    return () => { cancelled = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const booting = !profileReady
  const showWelcome = profileReady && profileMode === 'none' && !['welcome', 'login', 'signup'].includes(path)

  if (booting) return <div className="boot-screen"><img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" /><div>广开智能答题助手</div></div>
  if (showWelcome) return <Suspense fallback={<div className="boot-screen">加载中…</div>}><WelcomePage onDone={() => { setProfileMode('local'); navigate('home') }} /></Suspense>

  return (
    <div className={`app-shell v2 ${primaryOf(path) === 'adventure' ? 'adv-mode' : ''} ${primaryOf(path) === 'me' ? 'me-mode' : ''}`}>
      <aside className="side-nav">
        <div className="side-brand">
          <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" />
          <div><div className="name">广开智能答题助手</div><div className="en">Open University AI Assistant</div></div>
        </div>
        <nav>
          {PRIMARY_TABS.map((n) => (
            <button key={n.id} className={primaryOf(path) === n.id ? 'active' : ''} onClick={() => switchPrimary(n.id)}>
              <NavIcon name={n.icon} /> {n.label}
            </button>
          ))}
          <div className="side-sep" />
          <button className={path === 'search' ? 'active' : ''} onClick={() => navigate('search')}><Search size={19} /> 全局搜索</button>
        </nav>
        <div className="side-foot">v{APP_VERSION}<br />共 {courseCount} 门课程 · 数据保存在本机</div>
      </aside>

      <div className="main-area">
        <div className={`page-route dir-${dir}`} key={route.key} data-path={path} data-dir={dir}>
          <Suspense fallback={<div className="page"><div className="card muted center">加载中…</div></div>}>
            <PageOutlet route={route} path={path} params={params} notify={notify} go={go} dark={dark} setDark={(v) => setPrefs((p) => normalizePrefs({ ...p, theme: v ? 'dark' : 'light' }))} prefs={prefs} />
          </Suspense>
        </div>

        <nav className="tabbar" aria-label="主导航">
          {PRIMARY_TABS.map((n) => (
            <button key={n.id} className={primaryOf(path) === n.id ? 'active' : ''} onClick={() => switchPrimary(n.id)} aria-current={primaryOf(path) === n.id ? 'page' : undefined}>
              <NavIcon name={n.icon} size={22} /> {n.label}
            </button>
          ))}
        </nav>
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  )
}

function NavIcon({ name, size = 19 }: { name: string; size?: number }) {
  switch (name) {
    case 'Home': return <Home size={size} />
    case 'BookOpen': return <BookOpen size={size} />
    case 'Swords': return <Swords size={size} />
    case 'TrendingUp': return <TrendingUp size={size} />
    case 'User': return <UserIcon size={size} />
    default: return <Home size={size} />
  }
}

// ---------- 路由出口 ----------
function PageOutlet({ route, path, params, notify, go: goFn, dark, setDark, prefs }: {
  route: RouteState; path: string; params: Record<string, string>; notify: (m: string) => void
  go: (t: any, arg?: any) => void; dark: boolean; setDark: (v: boolean) => void; prefs: Prefs
}) {
  void route
  const courseId = params.courseId ?? ''
  const questionId = params.questionId ?? ''
  switch (path) {
    // ===== 首页 =====
    case 'home': return <HomePage go={goFn} prefs={prefs} notify={notify} />
    case 'learn': return <LazyHubs.Learn />
    case 'adventure': return <LazyHubs.Adventure />
    case 'grow': return <LazyHubs.Grow />
    case 'me': return <MeCenterL dark={dark} setDark={setDark} notify={notify} go={goFn} />
    case 'welcome': return <WelcomePage onDone={() => navigate('home')} />
    // ===== 学习 =====
    case 'learn/courses': return <CoursesPage onOpen={(id) => navigate('learn/course', { courseId: id })} notify={notify} />
    case 'learn/course': return <CourseDetailPage courseId={courseId} onBack={() => back('learn/courses')} notify={notify} onWeakAnalysis={(id) => navigate('grow/weak', { courseId: id })} />
    case 'learn/practice': return <AnswerPage initialCourseId={courseId || null} key={route.key} notify={notify} onStartExam={(cid) => navigate('learn/exam', cid ? { courseId: cid } : {})} onCourseChange={(cid) => { if (cid) sessionStorage.setItem('gk-last-course', cid) }} />
    case 'learn/wrong': return <WrongBookPage go={goFn} />
    case 'learn/exam': return <ExamPage initialCourseId={courseId || null} />
    case 'learn/quality': return <QualityPages sub="home" go={goFn} notify={notify} />
    case 'learn/quality/issues': return <QualityPages sub="issues" initialFilter={params.filter} initialCourseId={params.courseId} go={goFn} notify={notify} />
    case 'learn/quality/feedback': return <QualityPages sub="feedback" go={goFn} notify={notify} />
    case 'learn/quality/review': return <ReviewCenterPage go={goFn} notify={notify} questionId={questionId || null} />
    case 'learn/review-center': return <ReviewCenterPage go={goFn} notify={notify} questionId={questionId || null} />
    case 'learn/search': return <SearchPage onBack={() => back('learn')} go={goFn} />
    case 'learn/review': return <LazyGrow.ReviewPlan notify={notify} />
    // ===== 冒险 =====
    case 'adventure/pet': return <PetPage onBack={() => back('adventure')} />
    case 'adventure/challenge': return <ChallengePage onBack={() => back('adventure')} />
    case 'adventure/chest': return <ChestPage notify={notify} />
    case 'adventure/map': return courseId
      ? <AdventureMapPage courseId={courseId} onBack={() => back('adventure/map')} onPractice={(cid, lk) => { try { sessionStorage.setItem('gk-adv-level', JSON.stringify({ courseId: cid, levelKey: lk })) } catch { /* ignore */ } navigate('learn/practice', { courseId: cid }) }} />
      : <LazyHubs.MapPicker />
    case 'adventure/medals': return <MedalsPage onBack={() => back('adventure')} />
    case 'adventure/dress': return <DressPage onBack={() => back('adventure')} />
    case 'adventure/ai': return <AiPartnerPage onBack={() => back('adventure')} notify={notify} />
    case 'adventure/report': return <YearReportPage onBack={() => back('grow/reports')} />
    // ===== 成长 =====
    case 'grow/overview': return <StatsPage onBack={() => back('grow')} go={goFn} />
    case 'grow/weak': return courseId
      ? <WeakAnalysisPage courseId={courseId} onBack={() => back('grow/weak')} onPractice={(cid, k) => { try { sessionStorage.setItem('gk-kp-request', JSON.stringify({ courseId: cid, knowledgePoint: k })) } catch { /* ignore */ } navigate('learn/practice', { courseId: cid, kp: k }) }} />
      : <LazyGrow.WeakPicker />
    case 'grow/review-plan': return <LazyGrow.ReviewPlan notify={notify} />
    case 'grow/reports': return <LazyGrow.Reports />
    case 'grow/achievements': return <LazyGrow.Achievements go={goFn} />
    // ===== 我的 =====
    case 'me/profile': return <LazyMe.Profile notify={notify} />
    case 'me/customize': return <CustomizePageL notify={notify} />
    case 'me/account': return <LazyMe.Account notify={notify} />
    case 'me/sync': return <LazyMe.Sync notify={notify} />
    case 'me/learning': return <LazyMe.Learning />
    case 'me/rewards': return <RewardsPage onBack={() => back('me')} />
    case 'me/favorites': return <LazyMe.Favorites notify={notify} />
    case 'me/messages': return <LazyMe.Messages notify={notify} />
    case 'me/recents': return <LazyMe.Recents notify={notify} />
    case 'me/history': return <LazyMe.History />
    case 'me/appearance': return <SettingsPage onBack={() => back('me')} notify={notify} />
    case 'me/data': return <MePage dark={dark} setDark={setDark} notify={notify} go={goFn} />
    case 'me/about': return <LazyMe.About notify={notify} />
    case 'me/changelog': return <LazyMe.Changelog />
    case 'search': return <GlobalSearchPage />
    default: return <div className="page"><div className="card muted center">没有找到页面「{path}」<div className="sheet-actions"><button className="btn btn-primary" onClick={() => navigate('home')}>回首页</button></div></div></div>
  }
}

void QUICK_ACTIONS; void ChevronLeft; void ChevronRight; void getUIState
