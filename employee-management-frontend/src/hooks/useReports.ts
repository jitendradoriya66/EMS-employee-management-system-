import { useCallback, useEffect, useState } from 'react'
import apiClient from '@/utils/apiClient'

export type ExportReportType = 'attendance' | 'leave' | 'workforce' | 'tasks'
export type ExportFileFormat = 'pdf' | 'xlsx' | 'csv'

export interface Report {
  id: string
  title: string
  reportType: ExportReportType | string
  generatedByName: string
  createdAt: string
  exportFormat: string
  department: string
  startDate: string
  endDate: string
  rowCount: number
  sizeLabel: string
}

export interface ExportRequestParams {
  reportType: ExportReportType
  exportFormat: ExportFileFormat
  department?: string
  startDate?: string
  endDate?: string
}

const formatBytes = (bytes?: number): string => {
  if (!bytes || bytes <= 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

const extractFilename = (disposition: string | undefined, fallback: string): string => {
  if (!disposition) return fallback
  const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";\n]+)"?/i)
  return match?.[1] ? decodeURIComponent(match[1]) : fallback
}

export const useReports = () => {
  const [reports, setReports] = useState<Report[]>([])
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState<ExportFileFormat | null>(null)

  const fetchReports = useCallback(async () => {
    try {
      setLoading(true)
      const { data } = await apiClient.get('/api/v1/reports/?page_size=25')
      const results = data.results || data
      setReports(
        Array.isArray(results)
          ? results.map((item: any) => {
              const payload = item.data_payload || {}
              return {
                id: item.id,
                title: item.title || `Report ${item.id}`,
                reportType: item.report_type || 'workforce',
                generatedByName: item.generated_by_name || 'Admin',
                createdAt: item.created_at
                  ? new Date(item.created_at).toLocaleString()
                  : '—',
                exportFormat: (payload.export_format || 'pdf').toUpperCase(),
                department: payload.department || 'all',
                startDate: payload.start_date || '',
                endDate: payload.end_date || '',
                rowCount: Number(payload.row_count ?? 0),
                sizeLabel: formatBytes(payload.size_bytes),
              }
            })
          : []
      )
    } catch (err) {
      console.error('Failed to fetch reports', err)
      setReports([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchReports()
  }, [fetchReports])

  const exportReport = async ({
    reportType,
    exportFormat,
    department = 'all',
    startDate,
    endDate,
  }: ExportRequestParams) => {
    try {
      setExporting(exportFormat)
      const response = await apiClient.get('/api/v1/reports/export/', {
        params: {
          report_type: reportType,
          export_format: exportFormat,
          department: department || 'all',
          ...(startDate ? { start_date: startDate } : {}),
          ...(endDate ? { end_date: endDate } : {}),
        },
        responseType: 'blob',
      })

      const fallback = `ems_${reportType}_report.${exportFormat}`
      const filename = extractFilename(response.headers?.['content-disposition'], fallback)
      const blobUrl = window.URL.createObjectURL(new Blob([response.data]))
      const link = document.createElement('a')
      link.href = blobUrl
      link.setAttribute('download', filename)
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(blobUrl)

      await fetchReports()
    } finally {
      setExporting(null)
    }
  }

  return { reports, loading, exporting, fetchReports, exportReport }
}
