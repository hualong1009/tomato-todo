import { describe, expect, it } from 'vitest'
import {
  BOARD_COLUMNS,
  boardColumnOf,
  boardDropPatch,
  compareBoardTodos
} from '../src/shared/board'
import { updateTodo } from '../src/shared/operations'
import { getTodoStatus } from '../src/shared/todoUtils'
import type { Todo } from '../src/shared/types'
import { makeState } from './helpers'

const NOW = Date.parse('2026-06-15T12:00:00.000Z')

function todo(overrides: Partial<Todo> = {}): Todo {
  return {
    id: 'todo-1',
    title: '示例',
    content: '',
    groupId: 'inbox',
    urgency: 'medium',
    expectedAt: null,
    startedAt: null,
    completedAt: null,
    archivedAt: null,
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    pinned: false,
    pomodoroCount: 0,
    focusMinutes: 0,
    focusLog: [],
    stickyColor: '#fff3b0',
    stickyOpacity: 0.95,
    attachments: [],
    ...overrides
  }
}

describe('boardColumnOf', () => {
  it('归档的待办不出现在看板上', () => {
    expect(boardColumnOf(todo({ archivedAt: '2026-06-10T00:00:00.000Z' }), NOW)).toBeNull()
  })

  it('按派生状态归列', () => {
    expect(boardColumnOf(todo(), NOW)).toBe('not_started')
    expect(boardColumnOf(todo({ startedAt: '2026-06-10T00:00:00.000Z' }), NOW)).toBe('in_progress')
    expect(
      boardColumnOf(
        todo({ expectedAt: '2026-06-14T00:00:00.000Z' }),
        NOW
      )
    ).toBe('overdue')
    expect(
      boardColumnOf(
        todo({ startedAt: '2026-06-10T00:00:00.000Z', expectedAt: '2026-06-14T00:00:00.000Z' }),
        NOW
      )
    ).toBe('overdue')
    expect(
      boardColumnOf(todo({ completedAt: '2026-06-12T00:00:00.000Z' }), NOW)
    ).toBe('completed')
  })
})

describe('boardDropPatch', () => {
  it('列没有变化时返回 null', () => {
    expect(boardDropPatch(todo(), 'not_started', NOW)).toBeNull()
    expect(boardDropPatch(todo({ completedAt: '2026-06-12T00:00:00.000Z' }), 'completed', NOW)).toBeNull()
  })

  it('拖到进行中：写入开始时间并清除完成时间', () => {
    const patch = boardDropPatch(todo(), 'in_progress', NOW)
    expect(patch).toEqual({ started: true, completed: false })
    const state = makeState()
    const t = todo()
    state.todos.push(t)
    updateTodo(state, t.id, patch!)
    expect(getTodoStatus(t, NOW)).toBe('in_progress')
    expect(t.startedAt).toBeTruthy()
    expect(t.completedAt).toBeNull()
  })

  it('拖回未开始：清空开始与完成时间', () => {
    const t = todo({ startedAt: '2026-06-10T00:00:00.000Z' })
    const patch = boardDropPatch(t, 'not_started', NOW)
    expect(patch).toEqual({ started: false, completed: false })
    const state = makeState()
    state.todos.push(t)
    updateTodo(state, t.id, patch!)
    expect(getTodoStatus(t, NOW)).toBe('not_started')
    expect(t.startedAt).toBeNull()
  })

  it('拖到已完成：写入完成时间', () => {
    const patch = boardDropPatch(todo(), 'completed', NOW)
    expect(patch).toEqual({ completed: true })
    const state = makeState()
    const t = todo()
    state.todos.push(t)
    updateTodo(state, t.id, patch!)
    expect(getTodoStatus(t, NOW)).toBe('completed')
    expect(t.completedAt).toBeTruthy()
  })

  it('拖到逾期列：没有期望时间时把期望时间设为现在', () => {
    const patch = boardDropPatch(todo(), 'overdue', NOW)
    expect(patch?.completed).toBe(false)
    expect(Date.parse(patch!.expectedAt as string)).toBeLessThan(NOW)
    const state = makeState()
    const t = todo()
    state.todos.push(t)
    updateTodo(state, t.id, patch!)
    expect(getTodoStatus(t, NOW)).toBe('overdue')
  })

  it('拖到逾期列：未来的期望时间会被改成现在', () => {
    const t = todo({ expectedAt: '2026-06-20T00:00:00.000Z' })
    const patch = boardDropPatch(t, 'overdue', NOW)
    expect(Date.parse(patch!.expectedAt as string)).toBeLessThan(NOW)
    const state = makeState()
    state.todos.push(t)
    updateTodo(state, t.id, patch!)
    expect(getTodoStatus(t, NOW)).toBe('overdue')
  })

  it('从逾期列拖出：清除期望时间，否则会立刻回到逾期列', () => {
    const t = todo({ expectedAt: '2026-06-14T00:00:00.000Z', startedAt: '2026-06-10T00:00:00.000Z' })
    expect(boardColumnOf(t, NOW)).toBe('overdue')
    const patch = boardDropPatch(t, 'in_progress', NOW)
    expect(patch).toEqual({ started: true, completed: false, expectedAt: null })
    const state = makeState()
    state.todos.push(t)
    updateTodo(state, t.id, patch!)
    expect(getTodoStatus(t, NOW)).toBe('in_progress')
    expect(t.expectedAt).toBeNull()
  })

  it('已完成的待办可以拖到逾期列（取消完成并标记逾期）', () => {
    const t = todo({ completedAt: '2026-06-12T00:00:00.000Z', startedAt: '2026-06-10T00:00:00.000Z' })
    const patch = boardDropPatch(t, 'overdue', NOW)
    expect(patch?.completed).toBe(false)
    const state = makeState()
    state.todos.push(t)
    updateTodo(state, t.id, patch!)
    expect(getTodoStatus(t, NOW)).toBe('overdue')
    expect(t.completedAt).toBeNull()
  })

  it('未来的期望时间在普通列之间移动时保留', () => {
    const t = todo({ expectedAt: '2026-06-20T00:00:00.000Z' })
    const patch = boardDropPatch(t, 'in_progress', NOW)
    expect(patch).toEqual({ started: true, completed: false })
    const state = makeState()
    state.todos.push(t)
    updateTodo(state, t.id, patch!)
    expect(t.expectedAt).toBe('2026-06-20T00:00:00.000Z')
  })
})

describe('compareBoardTodos', () => {
  it('置顶优先，其次紧急程度与期望时间', () => {
    const list = [
      todo({ id: 'a', urgency: 'low' }),
      todo({ id: 'b', urgency: 'urgent', pinned: true }),
      todo({ id: 'c', urgency: 'high' }),
      todo({ id: 'd', urgency: 'high', expectedAt: '2026-06-16T00:00:00.000Z' })
    ]
    expect(list.slice().sort(compareBoardTodos).map((t) => t.id)).toEqual(['b', 'd', 'c', 'a'])
  })

  it('已完成的按完成时间倒序', () => {
    const list = [
      todo({ id: 'a', completedAt: '2026-06-10T00:00:00.000Z' }),
      todo({ id: 'b', completedAt: '2026-06-14T00:00:00.000Z' })
    ]
    expect(list.slice().sort(compareBoardTodos).map((t) => t.id)).toEqual(['b', 'a'])
  })

  it('看板列顺序固定为四列', () => {
    expect(BOARD_COLUMNS).toEqual(['not_started', 'in_progress', 'overdue', 'completed'])
  })
})
