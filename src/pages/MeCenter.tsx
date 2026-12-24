/** v1.2.2 个人中心主页面：顶部身份（支持自定义头像/背景）+ 分组入口 */
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  IdCard, ShieldCheck, Cloud, GraduationCap, Palette, Database, Info, ChevronRight, LogIn, UserPlus,
  Star, Bell, History, Clock, Coins, MessageSquare, RefreshCw, Pencil, ImagePlus, Check,
} from 'lucide-react'
import { db } from '../db'
import { getProfile, listMessages, recordVisit } from '../db/appdata'
import { saveProfile } from '../db/appdata'
import { currentAccount } from '../lib/auth'
import { cloudConfigured } from '../lib/cloud'
import { getRewardSummary } from '../db/reward'
import { navigate } from '../lib/router'
import { APP_VERSION } from '../version'
import type { Tab } from '../App'
import { backgroundStyle } from '../lib/customize'

export interface CenterStats { history: number; wrongs: number; rate: number | null; days: number }

export function useMeHeader() {
  const profile = useLiveQuery(() => getProfile(), [], null as any)
  const account = currentAccount()
  const summary = useLiveQuery(() => getRewardSummary(), [], null as any)
  const stats = useLiveQuery(async () => {
    const [history, wrongs] = await Promise.all([db.answerHistory.toArray(), db.wrongQuestions.toArray()])
    const judged = history.filter((a) => !a.pending)
    const correct = judged.filter((a) => a.isCorrect).length
    return { history: history.length, wrongs: wrongs.filter((w) => !w.mastered).length, rate: judged.length ? Math.round((correct / judged.length) * 100) : null, days: summary?.totalCheckins ?? 0 }
  }, [], { history: 0, wrongs: 0, rate: null as number | null, days: 0 })
  return { profile, account, summary, stats }
}

/** 我的页面顶部身份卡（头像/昵称/等级/积分/学习数据） */
export function MeHero({ profile, summary, stats, account }: { profile: any; summary: any; stats: CenterStats; account: any }) {
  const bg = profile?.centerBackground
  const hasBg = bg && bg.type !== 'default'
  const bgStyle = hasBg ? backgroundStyle(bg) : {}
  return (
    <div className={`me-hero ${hasBg ? 'has-custom-bg' : ''}`} style={bgStyle}>
      {hasBg && <div className="me-hero-scrim" aria-hidden="true" />}
      <div className="me-hero-inner">
      <div className="me-hero-top">
        <div className="me-avatar">
          {profile?.avatarImage
            ? <img src={profile.avatarImage} alt="我的头像" className="me-avatar-img" />
            : (profile?.avatar ?? '🎓')}
        </div>
        <div className="me-hero-info">
          <div className="me-name">{profile?.nickname || '学习者'} <span className="chip purple">{summary?.level.name ?? '学习新手'}</span></div>
          <div className="me-account-line">
            {account ? <span className="me-dot ok" /> : <span className="me-dot" />}
            {account ? `${account.mode === 'cloud' ? '云端账号' : '本地账号'} · ${account.email}` : '本地模式 · 未登录账号'}
          </div>
        </div>
        <button className="me-coin-btn" onClick={() => navigate('me/rewards')}><span>✦</span> {summary?.totalPoints ?? 0}</button>
      </div>
      <div className="me-stats">
        <button onClick={() => navigate('me/history')}><b>{stats.history}</b><span>累计答题</span></button>
        <button onClick={() => navigate('grow/overview')}><b>{stats.rate === null ? '—' : stats.rate + '%'}</b><span>正确率</span></button>
        <button onClick={() => navigate('grow/overview')}><b>{stats.days}</b><span>学习天数</span></button>
        <button onClick={() => navigate('grow/review-plan')}><b>{summary?.streak ?? 0}</b><span>连续打卡</span></button>
      </div>
      <div className="me-hero-actions">
        <button className="btn btn-secondary btn-sm" onClick={() => navigate('me/customize')}><ImagePlus size={14} /> 头像与背景</button>
        {account ? (
          <button className="btn btn-secondary btn-sm" onClick={() => navigate('me/account')}><ShieldCheck size={14} /> 账号与安全</button>
        ) : (
          <>
            <button className="btn btn-primary btn-sm" onClick={() => navigate('welcome')}><LogIn size={14} /> 登录 / 注册</button>
            <button className="btn btn-secondary btn-sm" onClick={() => navigate('me/account')}><UserPlus size={14} /> 绑定账号</button>
          </>
        )}
        <button className="btn btn-secondary btn-sm" onClick={() => navigate('me/sync')}><Cloud size={14} /> 云端同步</button>
      </div>
      </div>
    </div>
  )
}

export function MeCenter({ dark: _dark, setDark: _setDark, notify: _notify, go: _go }: { dark: boolean; setDark: (v: boolean) => void; notify: (m: string) => void; go: (tab: Tab, courseId?: any, section?: string) => any }) {
  const { profile, account, summary, stats } = useMeHeader()
  const unread = useLiveQuery(() => listMessages().then((l) => l.filter((m) => !m.read).length), [], 0)
  const [goCustom, setGoCustom] = useState(false)
  const groups: { title: string; icon: any; items: { icon: any; title: string; desc: string; path: string; badge?: string }[] }[] = [
    {
      title: '个人资料', icon: IdCard, items: [
        { icon: IdCard, title: profile?.nickname || '学习者', desc: `${profile?.avatarImage ? '自定义头像' : '头像 ' + (profile?.avatar ?? '🎓')} · 昵称 · 简介 · 账号信息`, path: 'me/profile' },
        { icon: ImagePlus, title: '头像与背景', desc: '上传头像（可裁剪/缩放）· 个人中心背景（内置素材/图片/渐变/纯色）· 恢复默认', path: 'me/customize' },
      ],
    },
    {
      title: '账号与安全', icon: ShieldCheck, items: [
        account
          ? { icon: ShieldCheck, title: account.email, desc: `${account.mode === 'cloud' ? '云端账号（Supabase）' : '本地账号（仅本机）'} · 已登录 · 修改密码 / 退出登录`, path: 'me/account' }
          : { icon: LogIn, title: '本地模式 · 未绑定账号', desc: '登录或注册后可跨设备同步；随时可在本页绑定，不影响本地数据', path: 'me/account' },
      ],
    },
    {
      title: '云端同步', icon: Cloud, items: [
        { icon: Cloud, title: cloudConfigured() ? (account?.mode === 'cloud' ? '已连接云端账号' : '登录后可开启同步') : '云端服务未配置（仅本地保存）', desc: '同步状态 · 首次数据对比 · 上传 / 下载 / 合并 · 冲突处理 · 离线补传', path: 'me/sync' },
      ],
    },
    {
      title: '我的学习', icon: GraduationCap, items: [
        { icon: Coins, title: '我的积分与等级', desc: `${summary?.totalPoints ?? 0} 积分 · ${summary?.level.name ?? '学习新手'} · 签到 ${summary?.streak ?? 0} 天`, path: 'me/rewards' },
        { icon: Star, title: '我的收藏', desc: '收藏的功能、题目、知识点与常用入口', path: 'me/favorites' },
        { icon: Bell, title: '我的消息', desc: unread ? `${unread} 条未读 · 提醒与通知` : '复习提醒、任务奖励、积分、升级、勋章、审核与同步', path: 'me/messages', badge: unread ? String(unread) : undefined },
        { icon: History, title: '最近访问', desc: '最近打开的页面，可一键继续', path: 'me/recents' },
        { icon: Clock, title: '学习历史', desc: '最近刷题轮次与答题记录', path: 'me/history' },
      ],
    },
    {
      title: '外观与个性化', icon: Palette, items: [
        { icon: Palette, title: '主题 · 字号 · 动画 · 音效 · 布局', desc: '浅色 / 深色 / 跟随系统 · 字号 · 动画开关 · 音效 · 宠物互动 · 首页布局 · 常用功能', path: 'me/appearance' },
      ],
    },
    {
      title: '数据管理', icon: Database, items: [
        { icon: Database, title: '导出备份 · 导入恢复', desc: '导出 JSON 备份 / 从备份恢复 / 数据完整性检查 / 清理缓存 / AI 与搜索设置', path: 'me/data' },
      ],
    },
    {
      title: '其他', icon: Info, items: [
        { icon: RefreshCw, title: '更新记录', desc: `v1.2.2 返回修复 · 头像与背景 · 卡通宠物 · 历史版本说明`, path: 'me/about' },
        { icon: MessageSquare, title: '意见反馈', desc: '关于软件与反馈入口', path: 'me/about' },
        { icon: Info, title: `关于 · v${APP_VERSION}`, desc: 'PWA 离线可用 · 数据保存在本机 IndexedDB', path: 'me/about' },
      ],
    },
  ]
  void goCustom; void setGoCustom; void saveProfile; void recordVisit; void Check; void Pencil
  return (
    <div className="page me-center">
      <h1 className="sr-only">我的</h1>
      <div className="me-hero-wrap">
        <MeHero profile={profile} summary={summary} stats={stats} account={account} />
      </div>

      {groups.map((g) => (
        <section key={g.title} className="me-group">
          <div className="me-group-title"><g.icon size={15} /> {g.title}</div>
          <div className="list me-group-list">
            {g.items.map((it) => (
              <button key={it.title} className="list-row" onClick={() => navigate(it.path)}>
                <span className="icon-badge blue"><it.icon size={17} /></span>
                <div className="grow">
                  <div className="title">{it.title}</div>
                  <div className="sub">{it.desc}</div>
                </div>
                {it.badge && <span className="chip red">{it.badge}</span>}
                <ChevronRight size={17} className="chevron" />
              </button>
            ))}
          </div>
        </section>
      ))}
      <p className="permission-hint center" style={{ marginTop: 16 }}>v{APP_VERSION} · 数据保存在本机；登录后可在「云端同步」备份与跨设备恢复</p>
    </div>
  )
}

/** 顶栏返回按钮（二级页面用） */
export function SubHeader({ title, desc, backTo = true, right }: { title: string; desc?: string; backTo?: boolean; right?: React.ReactNode }) {
  return (
    <div className="sub-head">
      {backTo && <button className="back-btn" onClick={() => { import('../lib/router').then((m) => m.back()) }}>‹ 返回</button>}
      <div className="grow"><h1>{title}</h1>{desc && <p className="subtitle">{desc}</p>}</div>
      {right}
    </div>
  )
}
