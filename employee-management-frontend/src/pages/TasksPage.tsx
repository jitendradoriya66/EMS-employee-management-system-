import React, { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Edit3,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { Task, TaskStatus, useTasks } from '@/hooks/useTasks'
import { fetchEmployees } from '@/utils/api'
import { formatDate } from '@/utils/helpers'
import type { Employee } from '@/types'
import { Button } from '@/components/common/Button'
import { Input } from '@/components/common/Input'
import { Select } from '@/components/common/Select'
import { Badge } from '@/components/common/Badge'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState } from '@/components/common/EmptyState'
import { UnifiedLoader } from '@/components/common/UnifiedLoader'

type FilterTab = 'all' | TaskStatus | 'overdue'

const STATUS_OPTIONS: Array<{ value: TaskStatus; label: string }> = [
  { value: 'todo', label: 'To Do' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'done', label: 'Done' },
]

const STATUS_BADGE: Record<TaskStatus, { label: string; variant: 'neutral' | 'warning' | 'success' }> = {
  todo: { label: 'To Do', variant: 'neutral' },
  in_progress: { label: 'In Progress', variant: 'warning' },
  done: { label: 'Done', variant: 'success' },
}

const isTaskOverdue = (task: Task): boolean => {
  if (!task.dueDate || task.status === 'done') return false
  const todayStr = new Date().toISOString().slice(0, 10)
  return task.dueDate < todayStr
}

export const TasksPage: React.FC = () => {
  const { user } = useAuth()
  const isAdminOrHr = (user?.role ?? 'employee') !== 'employee'
  const {
    tasks,
    projects,
    loading,
    createTask,
    updateTask,
    updateTaskStatus,
    deleteTask,
  } = useTasks()

  const [employees, setEmployees] = useState<Employee[]>([])
  const [search, setSearch] = useState('')
  const [activeTab, setActiveTab] = useState<FilterTab>('all')
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingTask, setEditingTask] = useState<Task | null>(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    title: '',
    description: '',
    assignee: '',
    project: '',
    due_date: '',
    status: 'todo' as TaskStatus,
  })

  useEffect(() => {
    if (!isAdminOrHr) return
    fetchEmployees(undefined, { page: 1, limit: 100 })
      .then(res => setEmployees(res.employees))
      .catch(() => setEmployees([]))
  }, [isAdminOrHr])

  const counts = useMemo(() => {
    const todo = tasks.filter(t => t.status === 'todo').length
    const inProgress = tasks.filter(t => t.status === 'in_progress').length
    const done = tasks.filter(t => t.status === 'done').length
    const overdue = tasks.filter(isTaskOverdue).length
    return { total: tasks.length, todo, inProgress, done, overdue }
  }, [tasks])

  const filteredTasks = useMemo(() => {
    const query = search.trim().toLowerCase()
    return tasks.filter(task => {
      if (activeTab === 'overdue') {
        if (!isTaskOverdue(task)) return false
      } else if (activeTab !== 'all' && task.status !== activeTab) {
        return false
      }

      if (!query) return true
      return (
        task.title.toLowerCase().includes(query) ||
        task.description.toLowerCase().includes(query) ||
        (task.assigneeName || '').toLowerCase().includes(query) ||
        (task.projectName || '').toLowerCase().includes(query)
      )
    })
  }, [tasks, activeTab, search])

  const openCreateModal = () => {
    setEditingTask(null)
    setErrorMsg(null)
    setForm({
      title: '',
      description: '',
      assignee: employees[0]?.id || '',
      project: '',
      due_date: '',
      status: 'todo',
    })
    setModalOpen(true)
  }

  const openEditModal = (task: Task) => {
    setEditingTask(task)
    setErrorMsg(null)
    setForm({
      title: task.title,
      description: task.description,
      assignee: task.assignee || '',
      project: task.project || '',
      due_date: task.dueDate || '',
      status: task.status,
    })
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.title.trim()) {
      setErrorMsg('Task title is required.')
      return
    }
    try {
      setSaving(true)
      setErrorMsg(null)
      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        assignee: form.assignee || null,
        project: form.project || null,
        due_date: form.due_date || null,
        status: form.status,
      }
      if (editingTask) {
        await updateTask(editingTask.id, payload)
      } else {
        await createTask(payload)
      }
      setModalOpen(false)
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Failed to save task.')
    } finally {
      setSaving(false)
    }
  }

  const handleStatusChange = async (taskId: string, nextStatus: TaskStatus) => {
    try {
      setUpdatingId(taskId)
      setErrorMsg(null)
      await updateTaskStatus(taskId, nextStatus)
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Could not update task status.')
    } finally {
      setUpdatingId(null)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await deleteTask(deleteTarget.id)
      setDeleteTarget(null)
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Could not delete task.')
      setDeleteTarget(null)
    }
  }

  if (loading) {
    return <UnifiedLoader message="Loading tasks..." />
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-lg"
    >
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-md">
        <div>
          <h1 className="section-title">
            {isAdminOrHr ? 'Task Assignment & Progress Tracker' : 'My Tasks'}
          </h1>
          <p className="section-subtitle mt-xs">
            {isAdminOrHr
              ? 'Assign tasks to team members, set deadlines, and monitor completion.'
              : 'View your assigned work and update task progress.'}
          </p>
        </div>

        {isAdminOrHr && (
          <Button onClick={openCreateModal} className="gap-sm self-start sm:self-auto">
            <Plus className="h-4 w-4" />
            Assign Task
          </Button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-900/40 px-md py-sm text-sm text-red-700 dark:text-red-300 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg(null)} className="p-xs hover:opacity-75">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-md">
        {[
          { label: 'Total Tasks', value: counts.total, icon: ClipboardList, tone: 'text-primary' },
          { label: 'To Do', value: counts.todo, icon: Clock3, tone: 'text-slate-600 dark:text-slate-300' },
          { label: 'In Progress', value: counts.inProgress, icon: CalendarClock, tone: 'text-amber-600 dark:text-amber-400' },
          { label: 'Done', value: counts.done, icon: CheckCircle2, tone: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'Overdue', value: counts.overdue, icon: AlertTriangle, tone: 'text-rose-600 dark:text-rose-400' },
        ].map(stat => {
          const Icon = stat.icon
          return (
            <div key={stat.label} className="card p-md flex items-center justify-between gap-sm">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  {stat.label}
                </p>
                <p className={`mt-xs text-2xl font-extrabold ${stat.tone}`}>{stat.value}</p>
              </div>
              <Icon className={`h-5 w-5 flex-shrink-0 ${stat.tone}`} />
            </div>
          )
        })}
      </div>

      <div className="card p-md flex flex-col lg:flex-row lg:items-center lg:justify-between gap-md">
        <div className="flex flex-wrap gap-xs">
          {(
            [
              { id: 'all', label: `All (${counts.total})` },
              { id: 'todo', label: `To Do (${counts.todo})` },
              { id: 'in_progress', label: `In Progress (${counts.inProgress})` },
              { id: 'done', label: `Done (${counts.done})` },
              { id: 'overdue', label: `Overdue (${counts.overdue})` },
            ] as Array<{ id: FilterTab; label: string }>
          ).map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-md py-xs rounded-lg text-xs font-semibold transition-colors ${
                activeTab === tab.id
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-background text-text-secondary hover:text-text-primary border border-border'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="h-4 w-4 text-text-secondary absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search tasks, assignee, project..."
            className="input pl-9 text-sm w-full"
          />
        </div>
      </div>

      <div className="card overflow-hidden">
        {filteredTasks.length === 0 ? (
          <div className="p-xl">
            <EmptyState
              icon={ClipboardList}
              title="No tasks found"
              description={
                isAdminOrHr
                  ? 'Create a task or adjust your status and search filters.'
                  : 'You have no tasks matching this filter right now.'
              }
              action={
                isAdminOrHr
                  ? { label: 'Assign First Task', onClick: openCreateModal }
                  : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-background/60">
                <tr>
                  <th className="text-left py-md px-md text-xs font-bold uppercase tracking-wider text-text-secondary">
                    Task
                  </th>
                  <th className="text-left py-md px-md text-xs font-bold uppercase tracking-wider text-text-secondary">
                    Assignee
                  </th>
                  <th className="text-left py-md px-md text-xs font-bold uppercase tracking-wider text-text-secondary">
                    Project
                  </th>
                  <th className="text-left py-md px-md text-xs font-bold uppercase tracking-wider text-text-secondary">
                    Due Date
                  </th>
                  <th className="text-left py-md px-md text-xs font-bold uppercase tracking-wider text-text-secondary">
                    Status
                  </th>
                  {isAdminOrHr && (
                    <th className="text-right py-md px-md text-xs font-bold uppercase tracking-wider text-text-secondary">
                      Actions
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredTasks.map(task => {
                  const overdue = isTaskOverdue(task)
                  const badge = STATUS_BADGE[task.status] || STATUS_BADGE.todo
                  return (
                    <tr
                      key={task.id}
                      className="border-b border-border last:border-b-0 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-md px-md max-w-md">
                        <p className="font-semibold text-text-primary">{task.title}</p>
                        {task.description && (
                          <p className="text-xs text-text-secondary mt-xs line-clamp-2">
                            {task.description}
                          </p>
                        )}
                      </td>
                      <td className="py-md px-md">
                        <p className="font-medium text-text-primary">
                          {task.assigneeName || 'Unassigned'}
                        </p>
                        {task.assigneeDepartment && (
                          <p className="text-xs text-text-secondary">{task.assigneeDepartment}</p>
                        )}
                      </td>
                      <td className="py-md px-md text-text-secondary">
                        {task.projectName || 'General'}
                      </td>
                      <td className="py-md px-md">
                        <div className="flex flex-wrap items-center gap-xs">
                          <span className="text-text-primary">
                            {task.dueDate ? formatDate(task.dueDate) : 'No deadline'}
                          </span>
                          {overdue && <Badge variant="danger">Overdue</Badge>}
                        </div>
                      </td>
                      <td className="py-md px-md">
                        <div className="flex items-center gap-sm">
                          <select
                            aria-label={`Status for ${task.title}`}
                            value={task.status}
                            disabled={updatingId === task.id}
                            onChange={e =>
                              handleStatusChange(task.id, e.target.value as TaskStatus)
                            }
                            className="theme-select text-xs py-xs px-sm"
                          >
                            {STATUS_OPTIONS.map(opt => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                        </div>
                      </td>
                      {isAdminOrHr && (
                        <td className="py-md px-md text-right">
                          <div className="inline-flex items-center gap-xs">
                            <button
                              onClick={() => openEditModal(task)}
                              title="Edit task"
                              className="p-xs rounded-lg text-text-secondary hover:text-primary hover:bg-primary/10 transition-colors"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => setDeleteTarget(task)}
                              title="Delete task"
                              className="p-xs rounded-lg text-text-secondary hover:text-rose-600 hover:bg-rose-500/10 transition-colors"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && isAdminOrHr && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-md">
          <div className="card w-full max-w-lg p-lg space-y-md shadow-2xl">
            <div className="flex items-center justify-between border-b border-border pb-sm">
              <h2 className="text-lg font-bold text-text-primary">
                {editingTask ? 'Edit Task' : 'Assign New Task'}
              </h2>
              <button
                onClick={() => setModalOpen(false)}
                className="p-xs rounded-lg text-text-secondary hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-md">
              <Input
                id="task-title"
                label="Task Title"
                required
                value={form.title}
                onChange={e => setForm(prev => ({ ...prev, title: e.target.value }))}
                placeholder="e.g. Prepare Q4 Attendance Audit"
              />

              <div className="flex flex-col gap-xs">
                <label
                  htmlFor="task-description"
                  className="text-sm font-medium text-text-primary"
                >
                  Description
                </label>
                <textarea
                  id="task-description"
                  rows={3}
                  value={form.description}
                  onChange={e => setForm(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="Optional instructions or deliverables..."
                  className="input resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-md">
                <Select
                  id="task-assignee"
                  label="Assignee"
                  value={form.assignee}
                  onChange={e => setForm(prev => ({ ...prev, assignee: e.target.value }))}
                  options={[
                    { value: '', label: 'Unassigned' },
                    ...employees.map(emp => ({
                      value: emp.id,
                      label: `${emp.firstName} ${emp.lastName} (${emp.department})`,
                    })),
                  ]}
                />

                <Select
                  id="task-project"
                  label="Project (Optional)"
                  value={form.project}
                  onChange={e => setForm(prev => ({ ...prev, project: e.target.value }))}
                  options={[
                    { value: '', label: 'General / No Project' },
                    ...projects.map(p => ({ value: p.id, label: p.name })),
                  ]}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-md">
                <Input
                  id="task-due-date"
                  label="Due Date"
                  type="date"
                  value={form.due_date}
                  onChange={e => setForm(prev => ({ ...prev, due_date: e.target.value }))}
                />

                <Select
                  id="task-status"
                  label="Status"
                  value={form.status}
                  onChange={e =>
                    setForm(prev => ({ ...prev, status: e.target.value as TaskStatus }))
                  }
                  options={STATUS_OPTIONS}
                />
              </div>

              <div className="flex justify-end gap-sm pt-sm border-t border-border">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" isLoading={saving}>
                  {editingTask ? 'Save Changes' : 'Assign Task'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete Task"
        message={`Are you sure you want to delete "${deleteTarget?.title}"?`}
        confirmText="Delete"
        variant="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </motion.div>
  )
}
