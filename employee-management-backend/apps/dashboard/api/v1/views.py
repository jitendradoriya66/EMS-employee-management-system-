import datetime

from django.db.models import Avg, Count, Q, Sum
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.attendance.models.attendance import Attendance
from apps.departments.models.department import Department
from apps.employees.models.employee import Employee
from apps.leave.models.leave_request import LeaveRequest
from apps.tasks.models.task import Task


class DashboardMetricsAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, *args, **kwargs):
        user = request.user
        is_admin = bool(user.is_superuser or user.is_staff)

        employee_id = request.query_params.get("employee_id")
        department_name = request.query_params.get("department_name")
        range_val = request.query_params.get("range", "30d")

        employees = Employee.objects.select_related("user", "department").all()
        if not is_admin:
            try:
                emp_profile = user.employee_profile
                employees = employees.filter(id=emp_profile.id)
            except Exception:
                employees = Employee.objects.none()
        else:
            if employee_id and employee_id != "all":
                employees = employees.filter(id=employee_id)
            if department_name and department_name != "all":
                employees = employees.filter(department__name=department_name)

        today = datetime.date.today()
        date_cutoff = None
        if range_val == "7d":
            date_cutoff = today - datetime.timedelta(days=7)
        elif range_val == "30d":
            date_cutoff = today - datetime.timedelta(days=30)
        elif range_val == "90d":
            date_cutoff = today - datetime.timedelta(days=90)
        elif range_val == "365d":
            date_cutoff = today - datetime.timedelta(days=365)

        attendance_qs = Attendance.objects.filter(employee__in=employees)
        if date_cutoff:
            attendance_qs = attendance_qs.filter(date__gte=date_cutoff)

        total_attendance = attendance_qs.count()
        present_count = attendance_qs.filter(status__in=["present", "late"]).count()
        attendance_rate = (
            round((present_count / total_attendance) * 100) if total_attendance > 0 else 0
        )

        if is_admin:
            active_workforce = employees.filter(status="active").count()
            on_leave_status_count = employees.filter(status="on-leave").count()
            inactive_count = employees.filter(status="inactive").count()

            on_leave_count = LeaveRequest.objects.filter(
                employee__in=employees,
                status="approved",
                start_date__lte=today,
                end_date__gte=today,
            ).count()

            payroll_total = employees.aggregate(total=Sum("salary"))["total"] or 0.0

            performance_employees = employees.filter(performance_score__gt=0)
            avg_performance = performance_employees.aggregate(avg=Avg("performance_score"))["avg"]
            if avg_performance is not None:
                avg_performance = round(avg_performance)

            total_emp_count = employees.count()
            dept_counts = (
                employees.values("department__name")
                .annotate(count=Count("id"))
                .order_by("-count")
            )
            department_stats = []
            for item in dept_counts:
                dept_name = item["department__name"] or "Unassigned"
                count = item["count"]
                percentage = round((count / total_emp_count) * 100) if total_emp_count > 0 else 0
                department_stats.append(
                    {
                        "department": dept_name,
                        "count": count,
                        "percentage": percentage,
                    }
                )

            trend_qs = attendance_qs.values("date").annotate(val=Count("id")).order_by("date")
            trend_data = [
                {"label": item["date"].strftime("%Y-%m-%d"), "value": item["val"]}
                for item in trend_qs
            ]

            attendance_counts = attendance_qs.aggregate(
                present=Count("id", filter=Q(status="present")),
                late=Count("id", filter=Q(status="late")),
                leave=Count("id", filter=Q(status="leave")),
            )

            leave_qs = LeaveRequest.objects.filter(employee__in=employees)
            if date_cutoff:
                leave_qs = leave_qs.filter(start_date__gte=date_cutoff)
            leave_counts = leave_qs.aggregate(
                pending=Count("id", filter=Q(status="pending")),
                approved=Count("id", filter=Q(status="approved")),
                rejected=Count("id", filter=Q(status="rejected")),
            )

            task_qs = Task.objects.filter(
                Q(assignee__in=employees) | Q(assignee__isnull=True)
            )
            if department_name and department_name != "all":
                task_qs = Task.objects.filter(assignee__in=employees)
            task_counts = task_qs.aggregate(
                total=Count("id"),
                todo=Count("id", filter=Q(status="todo")),
                in_progress=Count("id", filter=Q(status="in_progress")),
                done=Count("id", filter=Q(status="done")),
                overdue=Count("id", filter=Q(due_date__lt=today) & ~Q(status="done")),
            )

            tenure_days_list = [
                max(0, (today - emp.start_date).days)
                for emp in employees
                if emp.start_date
            ]
            avg_tenure_days = (
                round(sum(tenure_days_list) / len(tenure_days_list))
                if tenure_days_list
                else 0
            )

            recent_activities = []
            recent_employees = employees.order_by("-start_date")[:5]
            for emp in recent_employees:
                name = f"{emp.user.first_name} {emp.user.last_name}"
                start_date_str = emp.start_date.strftime("%Y-%m-%d") if emp.start_date else "recently"
                recent_activities.append(
                    {
                        "title": f"Admin / HR added new Employee {name}",
                        "description": f"Position: {emp.position or 'Specialist'} • Started {start_date_str}",
                        "time": start_date_str,
                        "date": start_date_str,
                    }
                )

            recent_attendance = attendance_qs.select_related(
                "employee__user", "employee__department"
            ).order_by("-date")[:3]
            for att in recent_attendance:
                emp_name = f"{att.employee.user.first_name} {att.employee.user.last_name}"
                check_in_str = att.check_in_time.strftime("%H:%M") if att.check_in_time else "09:00"
                date_str = att.date.strftime("%Y-%m-%d")
                dept_label = att.employee.department.name if att.employee.department else "Unassigned"
                recent_activities.append(
                    {
                        "title": f"{emp_name} checked in",
                        "description": f"Status: {att.status.upper()} • Department: {dept_label} • Time: {check_in_str}",
                        "time": date_str,
                        "date": date_str,
                    }
                )

            recent_activities.sort(key=lambda x: x["date"], reverse=True)
            recent_activities = recent_activities[:6]

            return Response(
                {
                    "total_employees": total_emp_count,
                    "active_workforce": active_workforce,
                    "attendance_rate": attendance_rate,
                    "on_leave": on_leave_count,
                    "payroll_total": float(payroll_total),
                    "avg_performance": avg_performance,
                    "avg_tenure_days": avg_tenure_days,
                    "departments": list(
                        Department.objects.order_by("name").values_list("name", flat=True)
                    ),
                    "status_breakdown": {
                        "active": active_workforce,
                        "on_leave": on_leave_status_count,
                        "inactive": inactive_count,
                    },
                    "attendance_summary": {
                        "present": attendance_counts["present"] or 0,
                        "late": attendance_counts["late"] or 0,
                        "leave": attendance_counts["leave"] or 0,
                        "total": total_attendance,
                    },
                    "leave_summary": {
                        "pending": leave_counts["pending"] or 0,
                        "approved": leave_counts["approved"] or 0,
                        "rejected": leave_counts["rejected"] or 0,
                    },
                    "task_summary": {
                        "total": task_counts["total"] or 0,
                        "todo": task_counts["todo"] or 0,
                        "in_progress": task_counts["in_progress"] or 0,
                        "done": task_counts["done"] or 0,
                        "overdue": task_counts["overdue"] or 0,
                    },
                    "department_stats": department_stats,
                    "trend_data": trend_data,
                    "recent_activities": recent_activities,
                }
            )

        # Employee metrics
        try:
            emp = user.employee_profile
            salary = float(emp.salary) if emp.salary else 0.0
            perf_score = emp.performance_score or 100.0
        except Exception:
            salary = 0.0
            perf_score = 100.0

        total_hours = attendance_qs.aggregate(total=Sum("hours_worked"))["total"] or 0.0

        approved_leaves = LeaveRequest.objects.filter(employee__in=employees, status="approved")
        approved_days = sum(
            (leave.end_date - leave.start_date).days + 1 for leave in approved_leaves
        )
        available_leave_balance = max(0, 20 - approved_days)

        trend_qs = attendance_qs.values("date").annotate(val=Sum("hours_worked")).order_by("date")
        trend_data = [
            {
                "label": item["date"].strftime("%Y-%m-%d"),
                "value": float(item["val"]) if item["val"] is not None else 0.0,
            }
            for item in trend_qs
        ]

        recent_activities = []
        recent_attendance = attendance_qs.order_by("-date")[:5]
        for att in recent_attendance:
            check_in_str = att.check_in_time.strftime("%H:%M") if att.check_in_time else "09:00"
            date_str = att.date.strftime("%Y-%m-%d")
            recent_activities.append(
                {
                    "title": "Checked in",
                    "description": f"Status: {att.status.upper()} • Worked: {att.hours_worked} hrs • Time: {check_in_str}",
                    "time": date_str,
                    "date": date_str,
                }
            )

        return Response(
            {
                "my_attendance_rate": attendance_rate,
                "hours_logged": round(total_hours, 1),
                "available_leave_balance": available_leave_balance,
                "my_performance_score": perf_score,
                "my_monthly_salary": salary,
                "trend_data": trend_data,
                "recent_activities": recent_activities,
            }
        )
