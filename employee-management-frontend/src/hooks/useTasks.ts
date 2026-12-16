import { useCallback, useEffect, useState } from 'react'
import apiClient from '@/utils/apiClient'

export type TaskStatus = 'todo' | 'in_progress' | 'done'

export interface Task {
  id: string
  title: string
  description: string
  status: TaskStatus
  dueDate: string | null
  assignee: string | null
  assigneeName: string | null
  assigneeDepartment: string | null
  project: string | null
  projectName: string | null
  createdAt: string
}

export interface ProjectOption {
  id: string
  name: string
}

export interface TaskPayload {
  title: string
  description?: string
  status?: TaskStatus
  due_date?: string | null
  assignee?: string | null
  project?: string | null
}

const mapTask = (item: any): Task => ({
  id: item.id,
  title: item.title,
  description: item.description || '',
  status: (item.status || 'todo') as TaskStatus,
  dueDate: item.due_date || null,
  assignee: item.assignee || null,
  assigneeName: item.assigneeName || null,
  assigneeDepartment: item.assigneeDepartment || null,
  project: item.project || null,
  projectName: item.projectName || null,
  createdAt: item.created_at || '',
})

export const useTasks = () => {
  const [tasks, setTasks] = useState<Task[]>([])
  const [projects, setProjects] = useState<ProjectOption[]>([])
  const [loading, setLoading] = useState(true)

  const fetchTasks = useCallback(async () => {
    try {
      setLoading(true)
      const { data } = await apiClient.get('/api/v1/tasks/?page_size=100')
      const results = data.results || data
      setTasks(Array.isArray(results) ? results.map(mapTask) : [])
    } catch (err) {
      console.error('Failed to fetch tasks', err)
      setTasks([])
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchProjects = useCallback(async () => {
    try {
      const { data } = await apiClient.get('/api/v1/projects/?page_size=100')
      const results = data.results || data
      setProjects(
        Array.isArray(results)
          ? results.map((p: any) => ({ id: p.id, name: p.name }))
          : []
      )
    } catch (err) {
      console.error('Failed to fetch projects', err)
      setProjects([])
    }
  }, [])

  useEffect(() => {
    fetchTasks()
    fetchProjects()
  }, [fetchTasks, fetchProjects])

  const createTask = async (payload: TaskPayload) => {
    const cleanPayload = {
      ...payload,
      assignee: payload.assignee || null,
      project: payload.project || null,
      due_date: payload.due_date || null,
    }
    const { data } = await apiClient.post('/api/v1/tasks/', cleanPayload)
    await fetchTasks()
    return mapTask(data)
  }

  const updateTask = async (id: string, payload: Partial<TaskPayload>) => {
    const cleanPayload: Partial<TaskPayload> = { ...payload }
    if ('assignee' in cleanPayload) cleanPayload.assignee = cleanPayload.assignee || null
    if ('project' in cleanPayload) cleanPayload.project = cleanPayload.project || null
    if ('due_date' in cleanPayload) cleanPayload.due_date = cleanPayload.due_date || null
    const { data } = await apiClient.patch(`/api/v1/tasks/${id}/`, cleanPayload)
    await fetchTasks()
    return mapTask(data)
  }

  const updateTaskStatus = async (id: string, status: TaskStatus) => {
    const { data } = await apiClient.patch(`/api/v1/tasks/${id}/`, { status })
    setTasks(prev => prev.map(task => (task.id === id ? mapTask(data) : task)))
    return mapTask(data)
  }

  const deleteTask = async (id: string) => {
    await apiClient.delete(`/api/v1/tasks/${id}/`)
    setTasks(prev => prev.filter(task => task.id !== id))
  }

  return {
    tasks,
    projects,
    loading,
    fetchTasks,
    createTask,
    updateTask,
    updateTaskStatus,
    deleteTask,
  }
}
