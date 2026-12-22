import { useMemo, useState } from 'react'
import type { DragEvent } from 'react'
import { BOARD_COLUMNS, boardColumnOf, compareBoardTodos, COMPLETED_COLUMN_LIMIT } from '@shared/board'
import { URGENCY_META } from '@shared/defaults'
import type { Group, Todo, TodoStatus } from '@shared/types'
import { isOverdue, STATUS_META } from '@shared/todoUtils'
import { isMobile } from '../platform'
import { formatDue, markdownExcerpt } from '../utils/format'
import { AlertIcon, CalendarIcon, MoreIcon, TimerIcon } from './Icons'

/** HTML5 拖拽的数据类型，避免和页面里其他拖拽冲突 */
export const BOARD_DRAG_MIME = 'application/x-tomato-todo'

interface KanbanBoardProps {
  /** 未归档、已按搜索过滤的待办 */
  todos: Todo[]
  groups: Group[]
  selectedId: string | null
  now: number
  emptyText: string
  onSelect: (id: string) => void
  onContext: (event: React.MouseEvent, todo: Todo) => void
  onDropStatus: (todoId: string, target: TodoStatus) => void
  /** 已完成列折叠时，点击「查看全部」跳转到已完成列表视图 */
  onOpenCompletedView: () => void
}

/**
 * 待办看板：按状态分成竖向列，桌面端可直接拖动卡片切换状态，
 * 右键（或「更多」按钮）打开操作菜单编辑 / 查看详情。
 * 触屏设备上 HTML5 拖拽不可用，可通过右键菜单里的「移动到状态」完成同样的操作。
 */
export function KanbanBoard({
  todos,
  groups,
  selectedId,
  now,
  emptyText,
  onSelect,
  onContext,
  onDropStatus,
  onOpenCompletedView
}: KanbanBoardProps) {
  const [dragId, setDragId] = useState<string | null>(null)
  const [overColumn, setOverColumn] = useState<TodoStatus | null>(null)

  const groupMap = useMemo(() => new Map(groups.map((group) => [group.id, group])), [groups])

  const columns = useMemo(() => {
    const map = new Map<TodoStatus, Todo[]>(BOARD_COLUMNS.map((status) => [status, []]))
    for (const todo of todos) {
      const column = boardColumnOf(todo, now)
      if (column) map.get(column)!.push(todo)
    }
    for (const list of map.values()) list.sort(compareBoardTodos)
    return map
  }, [todos, now])

  const handleDragStart = (event: DragEvent, todo: Todo) => {
    event.dataTransfer.setData(BOARD_DRAG_MIME, todo.id)
    event.dataTransfer.setData('text/plain', todo.id)
    event.dataTransfer.effectAllowed = 'move'
    setDragId(todo.id)
  }

  const handleDragEnd = () => {
    setDragId(null)
    setOverColumn(null)
  }

  const handleColumnDragOver = (event: DragEvent, status: TodoStatus) => {
    if (!dragId) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setOverColumn(status)
  }

  const handleColumnDrop = (event: DragEvent, status: TodoStatus) => {
    event.preventDefault()
    const todoId = event.dataTransfer.getData(BOARD_DRAG_MIME) || dragId
    setDragId(null)
    setOverColumn(null)
    if (todoId) onDropStatus(todoId, status)
  }

  return (
    <div className="board" data-testid="board">
      {BOARD_COLUMNS.map((status) => {
        const meta = STATUS_META[status]
        const columnTodos = columns.get(status) ?? []
        // 已完成列只展示最近的若干条，其余折叠，避免看板被刷屏
        const isCompleted = status === 'completed'
        const visibleTodos = isCompleted ? columnTodos.slice(0, COMPLETED_COLUMN_LIMIT) : columnTodos
        const hiddenCount = columnTodos.length - visibleTodos.length
        return (
          <section
            key={status}
            className={`board-column ${overColumn === status ? 'drag-over' : ''}`}
            data-status={status}
            data-testid={`board-column-${status}`}
            onDragOver={(event) => handleColumnDragOver(event, status)}
            onDragLeave={() => setOverColumn((current) => (current === status ? null : current))}
            onDrop={(event) => handleColumnDrop(event, status)}
          >
            <header className="board-column-header">
              <span
                className="board-col-dot"
                style={{ background: meta.color, boxShadow: `0 0 10px ${meta.color}` }}
              />
              <h2>{meta.label}</h2>
              <span className="section-count">{columnTodos.length}</span>
              <span className="section-line" />
            </header>
            <div className="board-cards">
              {visibleTodos.map((todo) => (
                <BoardCard
                  key={todo.id}
                  todo={todo}
                  group={groupMap.get(todo.groupId)}
                  selected={selectedId === todo.id}
                  dragging={dragId === todo.id}
                  now={now}
                  onDragStart={handleDragStart}
                  onDragEnd={handleDragEnd}
                  onSelect={onSelect}
                  onContext={onContext}
                />
              ))}
              {columnTodos.length === 0 && (
                <div className="board-empty-hint">
                  {todos.length === 0 ? emptyText : '拖拽卡片到这里'}
                </div>
              )}
            </div>
            {isCompleted && hiddenCount > 0 && (
              <button
                className="board-column-footer"
                onClick={onOpenCompletedView}
                data-testid="board-completed-more"
              >
                还有 {hiddenCount} 条已完成，点击查看全部
              </button>
            )}
          </section>
        )
      })}
    </div>
  )
}

interface BoardCardProps {
  todo: Todo
  group?: Group
  selected: boolean
  dragging: boolean
  now: number
  onDragStart: (event: DragEvent, todo: Todo) => void
  onDragEnd: () => void
  onSelect: (id: string) => void
  onContext: (event: React.MouseEvent, todo: Todo) => void
}

function BoardCard({
  todo,
  group,
  selected,
  dragging,
  now,
  onDragStart,
  onDragEnd,
  onSelect,
  onContext
}: BoardCardProps) {
  const urgency = URGENCY_META[todo.urgency]
  const overdue = isOverdue(todo, now)
  const completed = Boolean(todo.completedAt)

  return (
    <article
      className={`board-card ${selected ? 'selected' : ''} ${dragging ? 'dragging' : ''} ${
        completed ? 'completed' : ''
      } ${overdue ? 'overdue' : ''}`}
      draggable
      onDragStart={(event) => onDragStart(event, todo)}
      onDragEnd={onDragEnd}
      onClick={() => onSelect(todo.id)}
      onContextMenu={(event) => {
        event.preventDefault()
        onContext(event, todo)
      }}
      data-testid="board-card"
      data-todo-id={todo.id}
      data-status={boardColumnOf(todo, now) ?? ''}
    >
      <div className="todo-glow" style={{ background: urgency.color }} />
      <div className="board-card-body">
        <h3 className="board-card-title">{todo.title}</h3>
        {todo.content.trim() && (
          <p className="board-card-excerpt">{markdownExcerpt(todo.content)}</p>
        )}
        <div className="todo-chips">
          <span className="chip chip-urgency" style={{ color: urgency.color }}>
            {urgency.label}
          </span>
          {todo.expectedAt && (
            <span className={`chip chip-date ${overdue ? 'is-overdue' : ''}`}>
              {overdue ? <AlertIcon size={12} /> : <CalendarIcon size={12} />}
              {formatDue(todo.expectedAt, now)}
            </span>
          )}
          {group && (
            <span className="chip chip-group">
              <i className="chip-dot" style={{ background: group.color }} />
              {group.name}
            </span>
          )}
          {todo.pomodoroCount > 0 && (
            <span className="chip chip-focus">
              <TimerIcon size={12} />
              {todo.pomodoroCount} 番茄
            </span>
          )}
        </div>
      </div>
      <button
        className="action-btn more board-card-more"
        title="更多操作（编辑 / 查看详情）"
        onClick={(event) => {
          event.stopPropagation()
          onContext(event, todo)
        }}
        data-testid="board-card-more"
      >
        <MoreIcon size={14} />
      </button>
      {!isMobile && <span className="board-drag-hint" title="拖动到其他列可切换状态">⋮⋮</span>}
    </article>
  )
}
