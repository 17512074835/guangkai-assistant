/** v1.2.3 内置题库增量同步：老用户库补齐新课程/新题目，并修复结构损坏（选项是 A/B/C/D 占位）的旧题。
 *  - 只在本地缺题、或本地题目结构损坏（looksStructurallyBroken）时写入；不覆盖正常题目与任何学习记录。
 *  - 返回 { addedCourses, addedQuestions, repaired } 供提示。
 */
import { db, importBackup } from './index'
import { looksStructurallyBroken } from './quality-types'

export interface BuiltinSyncResult { addedCourses: number; addedQuestions: number; repaired: number }

const FLAG = 'gk-builtin-bank-v123'

export async function syncBuiltinBank(): Promise<BuiltinSyncResult> {
  const empty = { addedCourses: 0, addedQuestions: 0, repaired: 0 }
  try { if (localStorage.getItem(FLAG)) return empty } catch { /* ignore */ }
  // 等空库首次自动载入完成（空库会自动载入全部内置题库）
  for (let i = 0; i < 80; i++) {
    try { if (localStorage.getItem('gk-builtin-autoloaded')) break } catch { /* ignore */ }
    if ((await db.courses.count()) > 0 && !localStorage.getItem('gk-builtin-autoloaded')) break
    await new Promise((r) => setTimeout(r, 500))
  }
  const res = await fetch(`${import.meta.env.BASE_URL}builtin-backup.json`)
  if (!res.ok) return empty
  const parsed = await res.json() as { courses: any[]; questions: any[] }
  const out: BuiltinSyncResult = { ...empty }
  // 1) 缺失课程（及新课程下的题目）走 importBackup（只导入新增课程，不覆盖已有）
  const localCourses = await db.courses.toArray()
  const haveIds = new Set(localCourses.map((c) => c.id))
  const haveNames = new Set(localCourses.map((c) => (c.name ?? '').trim().toLowerCase()))
  const missingCourses = (parsed.courses ?? []).filter((c) => !haveIds.has(c.id) && !haveNames.has((c.name ?? '').trim().toLowerCase()))
  if (missingCourses.length > 0) {
    const ids = new Set(missingCourses.map((c) => c.id))
    const r = await importBackup({ ...parsed, courses: missingCourses, questions: (parsed.questions ?? []).filter((q) => ids.has(q.courseId)) })
    out.addedCourses = r.addedCourses
    out.addedQuestions += r.addedQuestions
  }
  // 2) 已有课程下的新题 + 修复结构损坏的旧题
  const cidToName = new Map((await db.courses.toArray()).map((c) => [c.id, (c.name ?? '').trim().toLowerCase()]))
  const localQs = await db.questions.toArray()
  const localById = new Map(localQs.map((q) => [q.id, q]))
  const localStems = new Set(localQs.map((q) => (q.courseId + '|' + q.content.replace(/\s+/g, '').toLowerCase())))
  for (const q of parsed.questions ?? []) {
    const local = localById.get(q.id)
    if (!local) {
      if (!cidToName.has(q.courseId)) continue
      // 同课程同题干已存在则跳过，避免重复
      const key = q.courseId + '|' + String(q.content).replace(/\s+/g, '').toLowerCase()
      if (localStems.has(key)) continue
      await db.questions.add(q)
      localStems.add(key)
      out.addedQuestions += 1
      continue
    }
    // 本地题目损坏、内置版本完好 → 用内置版本修复（保留本地 id / createdAt）
    if (looksStructurallyBroken(local as any) && !looksStructurallyBroken(q as any)) {
      await db.questions.put({ ...q, createdAt: local.createdAt ?? q.createdAt })
      out.repaired += 1
    }
  }
  try { localStorage.setItem(FLAG, '1') } catch { /* ignore */ }
  return out
}
