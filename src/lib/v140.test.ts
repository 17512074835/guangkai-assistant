/**
 * v1.4.0 回归守护测试（静态断言 + 纯函数行为）：
 *  - 入口直达：首页开始刷题/消息/题目搜索/宝箱/常用功能、冒险 Hub 宝箱 → 各自目标页
 *  - 每日宝箱页：有开箱按钮 / 解锁规则 / 去签到 / 去刷题
 *  - 返回不闪屏：路由记录方向（back/tab/replace 不播进场动画），App 给 page-route 带 dir-*
 *  - 缩放锁定：viewport 禁缩放；CSS touch-action: manipulation 与输入框 ≥16px
 *  - 五页背景：resolvePageBackground 优先级 / 空值回退 / 样式生成 / profile 持久化字段
 *  - 更新日志：关于页只有一条入口，ChangelogPage 按版本逐条列
 *  - 冒险地图：10 门内置课程主题集合互不相同、只在本课程题库内分类、自建课程回退通用规则
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolvePageBackground, describeBg, pageBackgroundStyle, PAGE_KEYS } from './pageBackgrounds'
import { COURSE_TOPIC_SETS, classifyByCourse, topicSetOf } from './courseTopics'
import { CHANGELOG } from './changelog'
import homeSrc from '../pages/HomePage.tsx?raw'
import hubsSrc from '../pages/Hubs.tsx?raw'
import chestSrc from '../pages/ChestPage.tsx?raw'
import appSrc from '../App.tsx?raw'
import routerSrc from './router.ts?raw'
import custSrc from '../pages/CustomizePage.tsx?raw'
import meSubSrc from '../pages/MeSubPages.tsx?raw'
import settingsSrc from '../pages/SettingsPage.tsx?raw'
import adventureSrc from '../db/adventure.ts?raw'
import answerSrc from '../pages/AnswerPage.tsx?raw'
const css = readFileSync(fileURLToPath(new URL('../v140.css', import.meta.url)), 'utf8')
import weakSrc from '../pages/WeakAnalysisPage.tsx?raw'

const indexHtml = readFileSync(fileURLToPath(new URL('../../index.html', import.meta.url)), 'utf8')

describe('v1.4.0 入口直达', () => {
  it('v1.4.2：首页开始刷题进选科目页（不再自动开随机轮）；AnswerPage 提供科目卡片点选', () => {
    expect(homeSrc).toContain("navigate('learn/practice')")
    expect(homeSrc).not.toContain("auto: '1'")
    expect(appSrc).not.toContain('autoStart={params.auto')
    expect(answerSrc).not.toContain('autoStart')
    expect(answerSrc).toContain('subj-grid')
    expect(answerSrc).toContain('startWith')
  })
  it('首页消息直达消息中心、题目搜索直达 learn/search、宝箱直达 adventure/chest', () => {
    expect(homeSrc).toContain("navigate('me/messages')")
    expect(homeSrc).toContain("navigate('learn/search')")
    expect(homeSrc).toContain("navigate('adventure/chest')")
  })
  it('冒险 Hub 的每日宝箱入口直达 adventure/chest', () => {
    expect(hubsSrc).toContain("navigate('adventure/chest')")
  })
  it('宝箱页有开箱/去签到/去刷题与解锁规则，并接到 App 路由', () => {
    expect(chestSrc).toContain("openChest()")
    expect(chestSrc).toContain('开启宝箱')
    expect(chestSrc).toContain('去签到')
    expect(chestSrc).toContain("navigate('learn/practice')")
    expect(appSrc).toContain("case 'adventure/chest': return <ChestPage notify={notify} />")
  })
})

describe('v1.4.0 返回不闪屏', () => {
  it('router 记录导航方向：popstate 后退=back，一级导航=tab，replace=replace', () => {
    expect(routerSrc).toContain("export type NavDir = 'forward' | 'back' | 'replace' | 'tab'")
    expect(routerSrc).toContain("state.dir = idx < prevIdx ? 'back' : idx > prevIdx ? 'forward' : 'replace'")
    expect(routerSrc).toContain("opts.tab ? 'tab' : opts.replace ? 'replace' : 'forward'")
    expect(routerSrc).toContain("navigate(target.path, target.params, { tab: true })")
  })
  it('App 给 page-route 带 dir-* class；CSS 对 dir-back/tab/replace 关闭进场动画', () => {
    expect(appSrc).toContain('dir-${dir}')
    expect(appSrc).toContain('data-dir={dir}')
    for (const d of ['.page-route.dir-back .page', '.page-route.dir-tab .page', '.page-route.dir-replace .page']) {
      expect(css).toContain(d)
    }
    expect(css).toContain('animation: none !important')
  })
})

describe('v1.4.0 缩放锁定', () => {
  it('index.html viewport 禁止用户缩放', () => {
    expect(indexHtml).toMatch(/maximum-scale=1\.0/)
    expect(indexHtml).toMatch(/user-scalable=no/)
  })
  it('CSS：touch-action manipulation + 输入控件字号不小于 16px + iOS 文本框不小于 16px', () => {
    expect(css).toContain('touch-action: manipulation')
    expect(css).toContain('font-size: max(16px, 1em)')
    expect(css).toContain('input, select, textarea')
  })
})

describe('v1.4.0 五页背景', () => {
  it('单页背景优先于全部页面背景；未设置回退默认', () => {
    const all = { type: 'builtin', value: 'aurora' } as const
    const own = { type: 'solid', value: '#eef2ff' } as const
    expect(resolvePageBackground({ all, pages: { home: own } }, 'home')).toEqual(own)
    expect(resolvePageBackground({ all, pages: { home: own } }, 'learn')).toEqual(all)
    expect(resolvePageBackground({}, 'me')).toBeNull()
    expect(resolvePageBackground(undefined, 'home')).toBeNull()
  })
  it('默认背景 / 空值不生成样式；渐变 / 纯色 / 图片 / 内置素材生成正确样式', () => {
    expect(pageBackgroundStyle(null)).toBeNull()
    expect(pageBackgroundStyle({ type: 'default', value: '' })).toBeNull()
    expect(pageBackgroundStyle({ type: 'solid', value: '#eef2ff' })?.backgroundColor).toBe('#eef2ff')
    expect(pageBackgroundStyle({ type: 'gradient', value: 'linear-gradient(#fff,#000)' })?.backgroundImage).toContain('linear-gradient')
    expect(pageBackgroundStyle({ type: 'image', value: 'data:image/png;base64,AAA' })?.backgroundImage).toContain('data:image/png')
    expect(pageBackgroundStyle({ type: 'builtin', value: 'aurora' })?.backgroundImage).toBeTruthy()
  })
  it('五个一级页面键齐全；描述函数返回中文', () => {
    expect(PAGE_KEYS).toEqual(['home', 'learn', 'adventure', 'grow', 'me'])
    expect(describeBg(null)).toBe('默认')
    expect(describeBg({ type: 'solid', value: '#fff' })).toContain('纯色')
  })
  it('个性化页可设置全部页面/逐页目标并保存到 profile.pageBackgrounds；设置页有入口；App 应用背景', () => {
    expect(custSrc).toContain('页面背景（五个一级页面）')
    expect(custSrc).toContain("pbTarget")
    expect(custSrc).toContain('全部页面')
    expect(custSrc).toContain('pageBackgrounds: pageBg')
    expect(custSrc).toContain('pickPbFile')
    expect(settingsSrc).toContain('页面背景')
    expect(settingsSrc).toContain("navigate('me/customize')")
    expect(appSrc).toContain('applyPageBackground')
    expect(appSrc).toContain("window.addEventListener('gk-profile-saved', onSaved)")
  })
})

describe('v1.4.0 更新日志单入口', () => {
  it('关于页只有一条更新日志入口，不再铺开版本列表', () => {
    expect(meSubSrc).toContain("navigate('me/changelog')")
    expect(meSubSrc).toContain('共 {CHANGELOG.length} 个版本')
    expect(appSrc).toContain("case 'me/changelog'")
    expect(meSubSrc).toContain('export function ChangelogPage')
  })
  it('CHANGELOG 版本倒序（最新在前），最新为当前版本', () => {
    expect(CHANGELOG[0].version).toBe('1.4.4')
    const vs = CHANGELOG.map((c) => c.version)
    expect(vs.length).toBeGreaterThanOrEqual(8)
    expect(vs).toContain('1.4.0')
    expect(vs[0]).toBe('1.4.4')
    expect(new Set(vs).size).toBe(vs.length)
    for (const c of CHANGELOG) expect(c.items.length).toBeGreaterThan(0)
  })
})

describe('v1.4.0 冒险地图课程专属主题', () => {
  it('10 门内置课程各有主题集合，集合互不相同（不再出现「每门课地图一样」）', () => {
    expect(COURSE_TOPIC_SETS.length).toBeGreaterThanOrEqual(10)
    const sigs = COURSE_TOPIC_SETS.map((s) => s.rules.map((r) => r.label).join('|'))
    expect(sigs.length).toBeGreaterThanOrEqual(10)
    // 前 10 套（内置 10 门课程）标签集合互不相同
    const builtin = COURSE_TOPIC_SETS.slice(0, 10)
    const sets = new Set(builtin.map((s) => s.rules.map((r) => r.label).sort().join('|')))
    expect(sets.size).toBe(10)
  })
  it('adventure.ts 普通关卡按 buildNormalLevels 生成，且自建课程回退旧 inferKnowledgePoint', () => {
    expect(adventureSrc).toContain('async function buildNormalLevels')
    expect(adventureSrc).toContain('classifyByCourse(q, courseName)')
    expect(adventureSrc).toContain('inferKnowledgePoint(q)')
    expect(adventureSrc).toContain('const built = await buildNormalLevels(courseId, questions, history)')
    expect(adventureSrc.split('buildNormalLevels(courseId, questions, history)').length).toBe(3)
  })
  it('薄弱分析与知识点专项刷题都用课程专属分类（未匹配课程回退）', () => {
    expect(weakSrc).toContain('classifyByCourse(q, course?.name)')
    expect(answerSrc).toContain('classifyByCourse(q, cname)')
  })
})


describe('v1.4.0 courseTopics 纯函数行为', () => {
  it('经济法题目归入经济法主题，不再掉进「市场营销 / 经济学基础」通用桶', () => {
    const q = { content: '关于有限责任公司董事会的规定，下列说法正确的是', explanation: '' }
    const kp = classifyByCourse(q, '经济法基础')
    expect(kp).toBe('公司与市场主体法')
    expect(kp).not.toBe('市场营销')
    expect(kp).not.toBe('经济学基础')
  })
  it('同一道题在不同课程里分类不同（课程专属，不串课）', () => {
    const q = { content: '市场调查的第一步是收集数据', explanation: '' }
    expect(classifyByCourse(q, '市场调查与预测')).toBe('调查概述与方案')
    expect(classifyByCourse(q, '市场营销')).toBe('营销观念与市场')
  })
  it('显式 knowledgePoint 优先；不认识的课程（自建/测试）返回 null 由调用方回退通用规则', () => {
    expect(classifyByCourse({ content: '任意', knowledgePoint: '自定义点' }, '经济法基础')).toBe('自定义点')
    expect(classifyByCourse({ content: '电子商务 B2C 是指什么？' }, '地图课')).toBeNull()
    expect(topicSetOf('地图课')).toBeNull()
    expect(topicSetOf('经济学基础')?.fallback).toBeTruthy()
  })
  it('10 门内置课程用名称都能匹配到各自的专属主题集合，且各自首关不同', () => {
    const names = ['客户服务管理', '电子商务概论', '市场调查与预测', '市场营销', '经济学基础', '统计基础', '人力资源', '财务管理', '经济法基础', '形势与政策']
    const firsts = names.map((n) => topicSetOf(n)?.rules[0]?.label)
    expect(firsts.every(Boolean)).toBe(true)
    expect(new Set(firsts).size).toBe(10)
  })
})


describe('v1.4.0 云端自动同步节流（纯逻辑）', () => {
  it('sync.ts 暴露 maybeAutoSync 与 3 分钟节流；App 定时调用（未配置/未登录时直接跳过）', async () => {
    const syncSrc = readFileSync(fileURLToPath(new URL('./sync.ts', import.meta.url)), 'utf8')
    expect(syncSrc).toContain('export async function maybeAutoSync')
    expect(syncSrc).toContain('AUTO_SYNC_MIN_INTERVAL = 3 * 60 * 1000')
    expect(syncSrc).toContain("acc.mode !== 'cloud'")
    expect(syncSrc).toContain('cloudConfigured()')
    expect(appSrc).toContain("import('./lib/sync')")
    expect(appSrc).toContain('maybeAutoSync')
  })
})
