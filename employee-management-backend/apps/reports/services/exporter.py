import csv
import datetime
import io
from typing import Any

from django.db.models import Q
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from apps.attendance.models.attendance import Attendance
from apps.employees.models.employee import Employee
from apps.leave.models.leave_request import LeaveRequest
from apps.tasks.models.task import Task


REPORT_LABELS = {
    "attendance": "Attendance Summary Report",
    "leave": "Leave Utilization Audit Report",
    "workforce": "Workforce Directory & Performance Report",
    "tasks": "Task Assignment & Progress Report",
}


def _parse_date(value: str | None) -> datetime.date | None:
    if not value:
        return None
    try:
        return datetime.date.fromisoformat(value)
    except ValueError:
        return None


def _employee_name(emp: Employee | None) -> str:
    if not emp or not emp.user:
        return "Unassigned"
    return f"{emp.user.first_name} {emp.user.last_name}".strip() or emp.user.email


def _department_name(emp: Employee | None) -> str:
    if emp and emp.department:
        return emp.department.name
    return "Unassigned"


def build_report_dataset(
    report_type: str,
    department: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
) -> tuple[str, list[str], list[list[Any]], list[tuple[str, str]]]:
    """Build report title, headers, rows, and summary pairs for export."""
    dept_filter = department if department and department != "all" else None
    start_dt = _parse_date(start_date)
    end_dt = _parse_date(end_date)

    if report_type == "attendance":
        qs = Attendance.objects.select_related("employee__user", "employee__department").all()
        if dept_filter:
            qs = qs.filter(employee__department__name=dept_filter)
        if start_dt:
            qs = qs.filter(date__gte=start_dt)
        if end_dt:
            qs = qs.filter(date__lte=end_dt)

        headers = ["Employee", "Department", "Date", "Check In", "Check Out", "Hours Worked", "Status"]
        rows = []
        present = late = leave = 0
        for item in qs.order_by("-date", "employee__user__first_name"):
            if item.status == "present":
                present += 1
            elif item.status == "late":
                late += 1
            elif item.status == "leave":
                leave += 1
            rows.append([
                _employee_name(item.employee),
                _department_name(item.employee),
                item.date.strftime("%Y-%m-%d"),
                item.check_in_time.strftime("%H:%M") if item.check_in_time else "-",
                item.check_out_time.strftime("%H:%M") if item.check_out_time else "-",
                f"{item.hours_worked:.1f}",
                item.status.title(),
            ])
        summary = [
            ("Total Entries", str(len(rows))),
            ("Present", str(present)),
            ("Late", str(late)),
            ("On Leave", str(leave)),
        ]
        return REPORT_LABELS["attendance"], headers, rows, summary

    if report_type == "leave":
        qs = LeaveRequest.objects.select_related("employee__user", "employee__department").all()
        if dept_filter:
            qs = qs.filter(employee__department__name=dept_filter)
        if start_dt:
            qs = qs.filter(end_date__gte=start_dt)
        if end_dt:
            qs = qs.filter(start_date__lte=end_dt)

        headers = ["Employee", "Department", "Start Date", "End Date", "Days", "Status", "Reason"]
        rows = []
        pending = approved = rejected = 0
        for item in qs.order_by("-created_at"):
            if item.status == "pending":
                pending += 1
            elif item.status == "approved":
                approved += 1
            elif item.status == "rejected":
                rejected += 1
            days = max(1, (item.end_date - item.start_date).days + 1)
            rows.append([
                _employee_name(item.employee),
                _department_name(item.employee),
                item.start_date.strftime("%Y-%m-%d"),
                item.end_date.strftime("%Y-%m-%d"),
                str(days),
                item.status.title(),
                (item.reason or "")[:120],
            ])
        summary = [
            ("Total Requests", str(len(rows))),
            ("Approved", str(approved)),
            ("Pending", str(pending)),
            ("Rejected", str(rejected)),
        ]
        return REPORT_LABELS["leave"], headers, rows, summary

    if report_type == "tasks":
        qs = Task.objects.select_related("assignee__user", "assignee__department", "project").all()
        if dept_filter:
            qs = qs.filter(assignee__department__name=dept_filter)
        if start_dt:
            qs = qs.filter(Q(due_date__gte=start_dt) | Q(due_date__isnull=True, created_at__date__gte=start_dt))
        if end_dt:
            qs = qs.filter(Q(due_date__lte=end_dt) | Q(due_date__isnull=True, created_at__date__lte=end_dt))

        today = datetime.date.today()
        headers = ["Title", "Assignee", "Department", "Project", "Status", "Due Date"]
        rows = []
        todo = in_progress = done = overdue = 0
        for item in qs.order_by("-created_at"):
            if item.status == "todo":
                todo += 1
            elif item.status == "in_progress":
                in_progress += 1
            elif item.status == "done":
                done += 1
            if item.due_date and item.due_date < today and item.status != "done":
                overdue += 1
            rows.append([
                item.title,
                _employee_name(item.assignee),
                _department_name(item.assignee),
                item.project.name if item.project else "General",
                item.status.replace("_", " ").title(),
                item.due_date.strftime("%Y-%m-%d") if item.due_date else "-",
            ])
        summary = [
            ("Total Tasks", str(len(rows))),
            ("To Do", str(todo)),
            ("In Progress", str(in_progress)),
            ("Done / Overdue", f"{done} / {overdue}"),
        ]
        return REPORT_LABELS["tasks"], headers, rows, summary

    # Default: workforce
    qs = Employee.objects.select_related("user", "department").all()
    if dept_filter:
        qs = qs.filter(department__name=dept_filter)
    if start_dt:
        qs = qs.filter(start_date__gte=start_dt)
    if end_dt:
        qs = qs.filter(start_date__lte=end_dt)

    headers = ["Employee", "Email", "Department", "Position", "Status", "Start Date", "Performance"]
    rows = []
    active = on_leave = inactive = 0
    for emp in qs.order_by("user__first_name", "user__last_name"):
        if emp.status == "active":
            active += 1
        elif emp.status == "on-leave":
            on_leave += 1
        elif emp.status == "inactive":
            inactive += 1
        rows.append([
            _employee_name(emp),
            emp.user.email if emp.user else "-",
            _department_name(emp),
            emp.position or "Employee",
            emp.status.replace("-", " ").title(),
            emp.start_date.strftime("%Y-%m-%d") if emp.start_date else "-",
            f"{emp.performance_score:.0f}%" if emp.performance_score is not None else "-",
        ])
    summary = [
        ("Total Employees", str(len(rows))),
        ("Active", str(active)),
        ("On Leave", str(on_leave)),
        ("Inactive", str(inactive)),
    ]
    return REPORT_LABELS["workforce"], headers, rows, summary


def render_csv_bytes(headers: list[str], rows: list[list[Any]]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    writer.writerows(rows)
    return buf.getvalue().encode("utf-8-sig")


def render_xlsx_bytes(
    title: str,
    headers: list[str],
    rows: list[list[Any]],
    summary: list[tuple[str, str]],
) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Report Data"

    header_fill = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True, size=11)
    title_font = Font(color="1E3A8A", bold=True, size=14)

    ws.cell(row=1, column=1, value=title).font = title_font
    ws.cell(
        row=2,
        column=1,
        value=f"Generated on {datetime.datetime.now().strftime('%Y-%m-%d %H:%M')}",
    ).font = Font(color="4B5563", italic=True, size=10)

    header_row = 4
    for col_idx, col_name in enumerate(headers, start=1):
        cell = ws.cell(row=header_row, column=col_idx, value=col_name)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="left", vertical="center")

    for r_idx, row_vals in enumerate(rows, start=header_row + 1):
        for c_idx, val in enumerate(row_vals, start=1):
            ws.cell(row=r_idx, column=c_idx, value=val)

    for col_idx in range(1, len(headers) + 1):
        col_letter = get_column_letter(col_idx)
        max_len = max(
            [len(str(ws.cell(row=r, column=col_idx).value or "")) for r in range(header_row, len(rows) + header_row + 1)]
            or [12]
        )
        ws.column_dimensions[col_letter].width = min(max(max_len + 4, 14), 44)

    summary_ws = wb.create_sheet(title="Summary")
    summary_ws.cell(row=1, column=1, value="Metric").font = header_font
    summary_ws.cell(row=1, column=1).fill = header_fill
    summary_ws.cell(row=1, column=2, value="Value").font = header_font
    summary_ws.cell(row=1, column=2).fill = header_fill
    for idx, (label, val) in enumerate(summary, start=2):
        summary_ws.cell(row=idx, column=1, value=label)
        summary_ws.cell(row=idx, column=2, value=val)
    summary_ws.column_dimensions["A"].width = 24
    summary_ws.column_dimensions["B"].width = 18

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def render_pdf_bytes(
    title: str,
    headers: list[str],
    rows: list[list[Any]],
    summary: list[tuple[str, str]],
    department: str | None = None,
) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(A4),
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "ReportTitle",
        parent=styles["Heading1"],
        fontSize=16,
        textColor=colors.HexColor("#1E3A8A"),
        spaceAfter=4,
    )
    meta_style = ParagraphStyle(
        "ReportMeta",
        parent=styles["Normal"],
        fontSize=9,
        textColor=colors.HexColor("#4B5563"),
        spaceAfter=10,
    )
    cell_style = ParagraphStyle(
        "ReportCell",
        parent=styles["Normal"],
        fontSize=8.5,
        leading=11,
        textColor=colors.HexColor("#1F2937"),
    )

    dept_label = department if department and department != "all" else "All Departments"
    elements = [
        Paragraph(title, title_style),
        Paragraph(
            f"Department: {dept_label}  |  Generated: {datetime.datetime.now().strftime('%Y-%m-%d %H:%M')}  |  Rows: {len(rows)}",
            meta_style,
        ),
    ]

    if summary:
        summary_table = Table(
            [[Paragraph(f"<b>{k}:</b> {v}", cell_style) for k, v in summary]],
            colWidths=[(doc.width) / len(summary)] * len(summary),
        )
        summary_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F1F5F9")),
                    ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                    ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                    ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ]
            )
        )
        elements.append(summary_table)
        elements.append(Spacer(1, 10))

    table_data = [
        [Paragraph(f"<b>{h}</b>", ParagraphStyle("Hdr", parent=cell_style, textColor=colors.white)) for h in headers]
    ]
    if rows:
        for row in rows:
            table_data.append([Paragraph(str(val).replace("&", "&amp;").replace("<", "&lt;"), cell_style) for val in row])
    else:
        table_data.append([Paragraph("No records match the selected filters.", cell_style)] + [""] * (len(headers) - 1))

    col_width = doc.width / max(len(headers), 1)
    data_table = Table(table_data, colWidths=[col_width] * len(headers), repeatRows=1)
    data_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1E3A8A")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    elements.append(data_table)

    doc.build(elements)
    return buf.getvalue()
