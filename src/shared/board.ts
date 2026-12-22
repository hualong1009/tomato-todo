import type { Todo, TodoStatus, UpdateTodoPatch } from './types'
import { getTodoStatus, isOverdue } from './todoUtils'

/** 看板列顺序：未开始 → 进行中 → 未完成（逾期）→ 已完成 */
export const BOARD_COLUMNS: readonly TodoStatus[] = [
  'not_started',
  'in_progress',
  'overdue',
  'completed'
]

/**
 * 看板「已完成」列最多直接展示的卡片数（按完成时间倒序取最近的）。
 * 超出的折叠起来，列底显示「查看全部」入口，避免已完成太多时看板拥挤、其他列显得不完整。
 */
export const COMPLETED_COLUMN_LIMIT = 8

/**
 * 待办在看板中所属的列。归档的待办不出现在看板上（返回 null）。
 * 「未完成（逾期）」是派生状态：超过期望完成时间且未完成。
 */
export function boardColumnOf(todo: Todo, now = Date.now()): TodoStatus | null {
  if (todo.archivedAt) return null
  return getTodoStatus(todo, now)
}

const URGENCY_RANK: Record<Todo['urgency'], number> = { urgent: 4, high: 3, medium: 2, low: 1 }

/** 看板卡片排序：置顶优先，其次紧急程度、期望完成时间；已完成列按完成时间倒序。 */
export function compareBoardTodos(a: Todo, b: Todo): number {
  if (Boolean(a.completedAt) && Boolean(b.completedAt)) {
    return Date.parse(b.completedAt ?? b.updatedAt) - Date.parse(a.completedAt ?? a.updatedAt)
  }
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
  const urgency = URGENCY_RANK[b.urgency] - URGENCY_RANK[a.urgency]
  if (urgency !== 0) return urgency
  const aExpected = a.expectedAt ? Date.parse(a.expectedAt) : Number.MAX_SAFE_INTEGER
  const bExpected = b.expectedAt ? Date.parse(b.expectedAt) : Number.MAX_SAFE_INTEGER
  if (aExpected !== bExpected) return aExpected - bExpected
  return Date.parse(b.createdAt) - Date.parse(a.createdAt)
}

/**
 * 计算「把待办拖到 target 列」需要的更新补丁；无需变化时返回 null。
 *
 * 状态落到字段上的映射：
 * - not_started：清空开始与完成时间；若当前逾期则同时清除期望时间，否则会立刻回到逾期列
 * - in_progress：写入开始时间并清除完成时间；逾期时同样清除期望时间
 * - overdue：逾期由期望完成时间判定，因此把期望时间设为现在（没有或未来的期望时间时）
 * - completed：写入完成时间（updateTodo 会自动补开始时间）
 */
export function boardDropPatch(
  todo: Todo,
  target: TodoStatus,
  now = Date.now()
): UpdateTodoPatch | null {
  const current = boardColumnOf(todo, now)
  if (!current || current === target) return null
  const overdue = isOverdue(todo, now)
  switch (target) {
    case 'not_started':
      return {
        started: false,
        completed: false,
        ...(overdue ? { expectedAt: null } : {})
      }
    case 'in_progress':
      return {
        started: true,
        completed: false,
        ...(overdue ? { expectedAt: null } : {})
      }
    case 'overdue': {
      const patch: UpdateTodoPatch = { completed: false }
      // 逾期判定是 due < now（严格小于），设成一分钟前确保立即生效
      if (!overdue) patch.expectedAt = new Date(now - 60_000).toISOString()
      return patch
    }
    case 'completed':
      return { completed: true }
  }
}
