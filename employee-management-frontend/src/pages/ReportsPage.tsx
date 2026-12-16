import React, { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  CalendarClock,
  Clock3,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react'
import { useEmployees } from '@/hooks/useEmployees'
import { useDepartments } from '@/hooks/useDepartments'
import {
  ExportFileFormat,
  ExportReportType,
  Report,
  useReports,
} from '@/hooks/useReports'
import { Button } from '@/components/common/Button'
import { Badge } from '@/components/common/Badge'
import { Select } from '@/components/common/Select'
import { Input } from '@/components/common/Input'
import { UnifiedLoader } from '@/components/common/UnifiedLoader'

interface ReportMetric {
  label: string
  value: string
  icon: React.ComponentType<{ className?: string }>
  tone: 'primary' | 'success' | 'warning' | 'danger'
}

const REPORT_TYPE_OPTIONS: Array<{ value: ExportReportType; label: string }> = [
  { value: 'attendance', label: 'Attendance Summary Report' },
  { value: 'leave', label: 'Leave Utilization Audit' },
  { value: 'workforce', label: 'Workforce Directory & Performance' },
  { value: 'tasks', label: 'Task Assignment & Progress' },
]

export const ReportsPage: React.FC = () => {
  const { employees, loading: empLoading } = useEmployees()
  const { departments, loading: deptLoading } = useDepartments()
  const {
    reports,
    loading: reportsLoading,
    exporting,
    exportReport,
  } = useReports()

  const [reportType, setReportType] = useState<ExportReportType>('attendance')
  const [selectedDept, setSelectedDept] = useState<string>('all')
  const [startDate, setStartDate] = useState<string>('')
  const [endDate, setEndDate] = useState<string>('')
  const [exportError, setExportError] = useState<string | null>(null)

  const reportDate = useMemo(
    () =>
      new Date().toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
    []
  )

  const departmentNames = useMemo(() => {
    const names = new Set<string>()
    departments.forEach(d => {
      if (d?.name) names.add(d.name)
    })
    employees.forEach(e => {
      if (e.department && e.department !== 'Unassigned') names.add(e.department)
    })
    return Array.from(names).sort()
  }, [departments, employees])

  const filteredEmployees = useMemo(() => {
    if (selectedDept === 'all') return employees
    return employees.filter(e => e.department === selectedDept)
  }, [employees, selectedDept])

  const summary = useMemo(() => {
    const totalEmployees = filteredEmployees.length
    const active = filteredEmployees.filter(employee => employee.status === 'active').length
    const onLeave = filteredEmployees.filter(employee => employee.status === 'on-leave').length
    const inactive = filteredEmployees.filter(employee => employee.status === 'inactive').length

    const attendance = filteredEmployees.reduce(
      (result, employee) => {
        const logs = employee.attendanceLog || []
        logs.forEach(entry => {
          result.total += 1
          if (entry.status === 'present') result.present += 1
          if (entry.status === 'late') result.late += 1
          if (entry.status === 'leave') result.leave += 1
        })
        return result
      },
      { total: 0, present: 0, late: 0, leave: 0 }
    )

    const perfList = filteredEmployees.filter(
      employee => typeof employee.performanceScore === 'number'
    )
    const avgPerformance = perfList.reduce(
      (sum, employee) => sum + (employee.performanceScore || 0),
      0
    )

    return {
      totalEmployees,
      active,
      onLeave,
      inactive,
      attendance,
      avgPerformance: perfList.length > 0 ? Math.round(avgPerformance / perfList.length) : 0,
    }
  }, [filteredEmployees])

  const topAbsences = useMemo(() => {
    return filteredEmployees
      .map(employee => {
        const logs = employee.attendanceLog || []
        const leaves = logs.filter(entry => entry.status === 'leave').length || 0
        const late = logs.filter(entry => entry.status === 'late').length || 0
        return {
          name: `${employee.firstName} ${employee.lastName}`,
          department: employee.department,
          leaves,
          late,
          total: leaves + late,
        }
      })
      .filter(item => item.total > 0)
      .sort((a, b) => b.total - a.total)
      .slice(0, 5)
  }, [filteredEmployees])

  const metrics: ReportMetric[] = [
    { label: 'Employees in Scope', value: String(summary.totalEmployees), icon: Users, tone: 'primary' },
    { label: 'Attendance Entries', value: String(summary.attendance.total), icon: Clock3, tone: 'success' },
    { label: 'On Leave', value: String(summary.onLeave), icon: CalendarClock, tone: 'warning' },
    { label: 'Inactive', value: String(summary.inactive), icon: ShieldCheck, tone: 'danger' },
  ]

  const toneClasses = {
    primary: 'bg-slate-950 text-white border-white/10 shadow-sm',
    success: 'bg-emerald-950 text-emerald-100 border-emerald-900/40 shadow-sm',
    warning: 'bg-amber-950 text-amber-100 border-amber-900/40 shadow-sm',
    danger: 'bg-rose-950 text-rose-100 border-rose-900/40 shadow-sm',
  }

  const handleExport = async (format: ExportFileFormat) => {
    try {
      setExportError(null)
      await exportReport({
        reportType,
        exportFormat: format,
        department: selectedDept,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      })
    } catch (err: any) {
      setExportError(
        err?.response?.data?.detail || `Failed to export ${format.toUpperCase()} report.`
      )
    }
  }

  const handleReExport = async (item: Report) => {
    try {
      setExportError(null)
      const fmt = (item.exportFormat || 'pdf').toLowerCase()
      const validFormat: ExportFileFormat =
        fmt === 'xlsx' || fmt === 'csv' || fmt === 'pdf' ? fmt : 'pdf'
      const validType: ExportReportType =
        item.reportType === 'leave' ||
        item.reportType === 'workforce' ||
        item.reportType === 'tasks'
          ? item.reportType
          : 'attendance'

      await exportReport({
        reportType: validType,
        exportFormat: validFormat,
        department: item.department || 'all',
        startDate: item.startDate || undefined,
        endDate: item.endDate || undefined,
      })
    } catch (err: any) {
      setExportError(err?.response?.data?.detail || 'Failed to re-export report.')
    }
  }

  if (empLoading || deptLoading) {
    return <UnifiedLoader message="Loading reports..." />
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-lg report-page"
    >
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-md no-print">
        <div>
          <h1 className="section-title">One-Click Report Exporter</h1>
          <p className="section-subtitle mt-xs">
            Export live Attendance, Leave, Workforce, and Task reports as PDF, Excel, or CSV.
          </p>
        </div>

        <div className="flex flex-wrap gap-sm">
          <Button
            variant="primary"
            isLoading={exporting === 'pdf'}
            onClick={() => handleExport('pdf')}
            className="gap-sm"
          >
            <FileText className="h-4 w-4" />
            Download PDF
          </Button>
          <Button
            variant="secondary"
            isLoading={exporting === 'xlsx'}
            onClick={() => handleExport('xlsx')}
            className="gap-sm"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Download Excel
          </Button>
          <Button
            variant="secondary"
            isLoading={exporting === 'csv'}
            onClick={() => handleExport('csv')}
            className="gap-sm"
          >
            <Download className="h-4 w-4" />
            Download CSV
          </Button>
          <Button variant="ghost" onClick={() => window.print()} className="gap-sm">
            <Printer className="h-4 w-4" />
            Print
          </Button>
        </div>
      </div>

      {exportError && (
        <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-900/40 px-md py-sm text-sm text-red-700 dark:text-red-300 no-print">
          {exportError}
        </div>
      )}

      <div className="card p-md no-print">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-md">
          <Select
            id="report-type"
            label="Report Type"
            value={reportType}
            onChange={e => setReportType(e.target.value as ExportReportType)}
            options={REPORT_TYPE_OPTIONS}
          />

          <Select
            id="report-department"
            label="Department"
            value={selectedDept}
            onChange={e => setSelectedDept(e.target.value)}
            options={[
              { value: 'all', label: 'All Departments' },
              ...departmentNames.map(name => ({ value: name, label: name })),
            ]}
          />

          <Input
            id="report-start-date"
            label="Start Date (Optional)"
            type="date"
            value={startDate}
            onChange={e => setStartDate(e.target.value)}
          />

          <Input
            id="report-end-date"
            label="End Date (Optional)"
            type="date"
            value={endDate}
            onChange={e => setEndDate(e.target.value)}
          />
        </div>
      </div>

      <div className="card p-lg sm:p-xl space-y-lg report-sheet">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-md border-b border-border pb-lg">
          <div>
            <div className="inline-flex items-center gap-sm rounded-full border border-border bg-background px-md py-xs text-xs font-semibold text-text-secondary">
              <FileText className="h-4 w-4 text-primary" />
              Workforce Hub Report Preview
            </div>
            <h2 className="mt-md text-2xl font-bold text-text-primary">
              {REPORT_TYPE_OPTIONS.find(opt => opt.value === reportType)?.label}
            </h2>
            <p className="mt-xs text-sm text-text-secondary">
              Preview generated on {reportDate} • Scope:{' '}
              {selectedDept === 'all' ? 'All Departments' : selectedDept}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-background px-md py-sm text-sm text-text-secondary">
            <p className="font-semibold text-text-primary">Export Ready</p>
            <p>PDF (ReportLab) • Excel / CSV (OpenPyXL)</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-md">
          {metrics.map(metric => {
            const Icon = metric.icon
            return (
              <div key={metric.label} className={`rounded-xl border p-md ${toneClasses[metric.tone]}`}>
                <div className="flex items-start justify-between gap-md">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-current/80">
                      {metric.label}
                    </p>
                    <p className="mt-sm text-3xl font-extrabold text-current">{metric.value}</p>
                  </div>
                  <Icon className="h-5 w-5 flex-shrink-0 text-current/90" />
                </div>
              </div>
            )
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-lg">
          <div className="lg:col-span-2 rounded-xl border border-border bg-background p-lg">
            <div className="flex items-center justify-between gap-md mb-md">
              <div>
                <h3 className="text-lg font-bold text-text-primary">Attendance Summary</h3>
                <p className="text-sm text-text-secondary mt-xs">
                  Present, late, and leave counts across logs in scope.
                </p>
              </div>
              <TrendingUp className="h-5 w-5 text-primary" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-md">
              {[
                {
                  label: 'Present',
                  value: summary.attendance.present,
                  tone: 'bg-green-50 text-green-700 dark:bg-green-950/30 dark:text-green-300',
                },
                {
                  label: 'Late',
                  value: summary.attendance.late,
                  tone: 'bg-yellow-50 text-yellow-700 dark:bg-yellow-950/30 dark:text-yellow-300',
                },
                {
                  label: 'Leave',
                  value: summary.attendance.leave,
                  tone: 'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300',
                },
              ].map(item => (
                <div key={item.label} className={`rounded-xl border border-border p-md ${item.tone}`}>
                  <p className="text-xs font-semibold uppercase tracking-wider">{item.label}</p>
                  <p className="mt-sm text-2xl font-extrabold">{item.value}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-background p-lg">
            <h3 className="text-lg font-bold text-text-primary">Key Notes</h3>
            <ul className="mt-md space-y-sm text-sm text-text-secondary">
              <li>
                Average performance score:{' '}
                <span className="font-semibold text-text-primary">{summary.avgPerformance}%</span>
              </li>
              <li>
                Current active workforce:{' '}
                <span className="font-semibold text-text-primary">{summary.active}</span>
              </li>
              <li>Full filtered datasets are exported directly from the backend database.</li>
            </ul>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-lg">
          <div className="rounded-xl border border-border bg-background p-lg">
            <h3 className="text-lg font-bold text-text-primary">Department Headcount</h3>
            <div className="mt-md grid grid-cols-1 sm:grid-cols-2 gap-sm text-sm">
              {departmentNames.length > 0 ? (
                departmentNames.map(department => {
                  const deptObj = departments.find(d => d.name === department)
                  const count =
                    deptObj?.headcount ??
                    employees.filter(employee => employee.department === department).length
                  return (
                    <div
                      key={department}
                      className="flex items-center justify-between rounded-lg border border-border px-md py-sm"
                    >
                      <span className="text-text-secondary">{department}</span>
                      <span className="font-semibold text-text-primary">{count}</span>
                    </div>
                  )
                })
              ) : (
                <p className="text-sm text-text-secondary">No departments found.</p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-background p-lg">
            <h3 className="text-lg font-bold text-text-primary">Employees Needing Review</h3>
            <div className="mt-md space-y-sm">
              {topAbsences.length > 0 ? (
                topAbsences.map(person => (
                  <div
                    key={person.name}
                    className="flex items-center justify-between gap-md rounded-lg border border-border px-md py-sm"
                  >
                    <div>
                      <p className="font-semibold text-text-primary">{person.name}</p>
                      <p className="text-xs text-text-secondary">{person.department}</p>
                    </div>
                    <div className="text-right text-xs text-text-secondary">
                      <p>{person.late} late</p>
                      <p>{person.leaves} leave</p>
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-sm text-text-secondary">
                  No leave or late trends to flag right now.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="card p-lg space-y-md no-print">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-sm">
          <div>
            <h3 className="text-lg font-bold text-text-primary">Saved Export History</h3>
            <p className="text-xs text-text-secondary">
              Recent reports generated and logged in the database.
            </p>
          </div>
          <Badge variant="neutral">{reports.length} saved</Badge>
        </div>

        {reportsLoading ? (
          <p className="text-sm text-text-secondary">Loading report history...</p>
        ) : reports.length === 0 ? (
          <p className="text-sm text-text-secondary">
            No exported reports yet. Use the download buttons above to generate your first PDF, Excel, or CSV report.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border">
                <tr>
                  <th className="text-left py-sm px-sm text-xs font-bold uppercase text-text-secondary">
                    Report
                  </th>
                  <th className="text-left py-sm px-sm text-xs font-bold uppercase text-text-secondary">
                    Type / Format
                  </th>
                  <th className="text-left py-sm px-sm text-xs font-bold uppercase text-text-secondary">
                    Rows / Size
                  </th>
                  <th className="text-left py-sm px-sm text-xs font-bold uppercase text-text-secondary">
                    Generated By
                  </th>
                  <th className="text-left py-sm px-sm text-xs font-bold uppercase text-text-secondary">
                    Created At
                  </th>
                  <th className="text-right py-sm px-sm text-xs font-bold uppercase text-text-secondary">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {reports.map(item => (
                  <tr
                    key={item.id}
                    className="border-b border-border last:border-b-0 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-sm px-sm font-semibold text-text-primary">{item.title}</td>
                    <td className="py-sm px-sm">
                      <div className="flex items-center gap-xs">
                        <Badge variant="primary">{item.reportType}</Badge>
                        <Badge variant="neutral">{item.exportFormat}</Badge>
                      </div>
                    </td>
                    <td className="py-sm px-sm text-text-secondary">
                      {item.rowCount} rows • {item.sizeLabel}
                    </td>
                    <td className="py-sm px-sm text-text-secondary">{item.generatedByName}</td>
                    <td className="py-sm px-sm text-text-secondary">{item.createdAt}</td>
                    <td className="py-sm px-sm text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleReExport(item)}
                        className="gap-xs"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </motion.div>
  )
}
