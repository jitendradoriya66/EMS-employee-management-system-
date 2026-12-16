import datetime

from django.http import HttpResponse
from rest_framework import generics
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from apps.reports.models import Report
from apps.reports.serializers.report import ReportSerializer
from apps.reports.services.exporter import (
    REPORT_LABELS,
    build_report_dataset,
    render_csv_bytes,
    render_pdf_bytes,
    render_xlsx_bytes,
)


def _ensure_admin_or_hr(user):
    if not (user.is_superuser or user.is_staff):
        raise PermissionDenied("Only Admin or HR users can access reports.")


class ReportListAPIView(generics.ListAPIView):
    serializer_class = ReportSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        _ensure_admin_or_hr(self.request.user)
        return Report.objects.select_related("generated_by").all()


class ReportExportAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, *args, **kwargs):
        _ensure_admin_or_hr(request.user)

        report_type = request.query_params.get("report_type", "attendance").lower()
        export_format = request.query_params.get("export_format", "pdf").lower()
        department = request.query_params.get("department", "all")
        start_date = request.query_params.get("start_date")
        end_date = request.query_params.get("end_date")

        if report_type not in REPORT_LABELS:
            raise ValidationError({"report_type": "Invalid report_type. Use attendance, leave, workforce, or tasks."})
        if export_format not in {"pdf", "xlsx", "csv"}:
            raise ValidationError({"export_format": "Invalid export_format. Use pdf, xlsx, or csv."})

        title, headers, rows, summary = build_report_dataset(
            report_type=report_type,
            department=department,
            start_date=start_date,
            end_date=end_date,
        )

        if export_format == "csv":
            payload = render_csv_bytes(headers, rows)
            content_type = "text/csv; charset=utf-8"
            ext = "csv"
        elif export_format == "xlsx":
            payload = render_xlsx_bytes(title, headers, rows, summary)
            content_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            ext = "xlsx"
        else:
            payload = render_pdf_bytes(title, headers, rows, summary, department=department)
            content_type = "application/pdf"
            ext = "pdf"

        Report.objects.create(
            title=f"{title} ({department if department != 'all' else 'All Departments'})",
            generated_by=request.user,
            report_type=report_type,
            data_payload={
                "export_format": export_format,
                "department": department,
                "start_date": start_date or "",
                "end_date": end_date or "",
                "row_count": len(rows),
                "size_bytes": len(payload),
            },
        )

        stamp = datetime.date.today().isoformat()
        filename = f"ems_{report_type}_report_{stamp}.{ext}"
        response = HttpResponse(payload, content_type=content_type)
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        response["Access-Control-Expose-Headers"] = "Content-Disposition"
        return response
